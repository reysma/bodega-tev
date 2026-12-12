// Lambda "api" de Bodega TEV (HTTP API payload 2.0, Cognito JWT).
// Grupos: ADMINS (todo) y OPERADORES (crear/leer/editar cargas, leer clientes, fotos; no borran).
import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, ScanCommand, QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const { TABLA_CARGAS, TABLA_CLIENTES, INDICE_GUIA, BUCKET_FOTOS } = process.env;
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
const s3 = new S3Client({});
const EXPIRA_SEG = 300;
const CARPETAS = ["guias", "carga"];
const TIPOS = ["RECIBIDA", "DESPACHADA"];

class HttpError extends Error {
  constructor(status, mensaje) { super(mensaje); this.status = status; }
}
const responder = (status, cuerpo) => ({
  statusCode: status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(cuerpo),
});

function grupos(event) {
  // Cognito entrega cognito:groups como texto "[ADMINS OPERADORES]" en el payload 2.0.
  const bruto = event.requestContext?.authorizer?.jwt?.claims?.["cognito:groups"];
  if (!bruto) return [];
  if (Array.isArray(bruto)) return bruto;
  return String(bruto).replace(/^\[|\]$/g, "").split(/[\s,]+/).filter(Boolean);
}
const usuario = (event) => {
  const c = event.requestContext?.authorizer?.jwt?.claims ?? {};
  return c.email || c.username || c.sub || "desconocido";
};
function exigirGrupo(event, permitidos) {
  const mios = grupos(event);
  if (!mios.some((g) => permitidos.includes(g))) {
    throw new HttpError(403, "No tienes permiso para esta acción");
  }
}
const soloAdmin = (event) => exigirGrupo(event, ["ADMINS"]);
const admin_u_operador = (event) => exigirGrupo(event, ["ADMINS", "OPERADORES"]);

function leerJson(event) {
  if (!event.body) throw new HttpError(400, "Falta el cuerpo de la petición");
  try {
    const texto = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
    const obj = JSON.parse(texto);
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) throw new Error();
    return obj;
  } catch {
    throw new HttpError(400, "El cuerpo no es un JSON válido");
  }
}

const texto = (v, max = 500) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, max));
const numero = (v, campo) => {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `${campo} debe ser un número positivo`);
  return n;
};
const claveFoto = (k) => typeof k === "string" && /^(guias|carga)\/[A-Za-z0-9._-]+$/.test(k) && !k.includes("..");

// ---------- Cargas ----------
function validarCarga(body, esNueva) {
  const c = {
    tipo: texto(body.tipo, 20),
    clienteId: texto(body.clienteId, 100),
    fecha: texto(body.fecha, 30),
    numeroGuia: texto(body.numeroGuia, 100),
    ordenCompra: texto(body.ordenCompra, 100),
    proveedor: texto(body.proveedor, 200),
    descripcion: texto(body.descripcion, 1000),
    pesoKg: numero(body.pesoKg, "pesoKg"),
    volumenM3: numero(body.volumenM3, "volumenM3"),
    fotoGuia: body.fotoGuia === undefined || body.fotoGuia === "" ? undefined : body.fotoGuia,
    fotosCarga: body.fotosCarga,
  };
  if (esNueva || c.tipo !== undefined) {
    if (!TIPOS.includes(c.tipo)) throw new HttpError(400, "tipo debe ser RECIBIDA o DESPACHADA");
  }
  if (esNueva || c.clienteId !== undefined) {
    if (!c.clienteId) throw new HttpError(400, "clienteId es obligatorio");
  }
  if (c.fotoGuia !== undefined && !claveFoto(c.fotoGuia)) throw new HttpError(400, "fotoGuia no es una ruta válida");
  if (esNueva || c.fotosCarga !== undefined) {
    if (!Array.isArray(c.fotosCarga) || c.fotosCarga.length < 1 || c.fotosCarga.length > 2) {
      throw new HttpError(400, "fotosCarga debe tener 1 o 2 fotos");
    }
    if (!c.fotosCarga.every(claveFoto)) throw new HttpError(400, "fotosCarga contiene rutas no válidas");
  }
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));
}

async function listarCargas(event) {
  const q = event.queryStringParameters ?? {};
  let items = [];
  if (q.numeroGuia) {
    const r = await db.send(new QueryCommand({
      TableName: TABLA_CARGAS, IndexName: INDICE_GUIA,
      KeyConditionExpression: "numeroGuia = :g", ExpressionAttributeValues: { ":g": q.numeroGuia },
    }));
    items = r.Items ?? [];
  } else {
    let clave;
    do {
      const r = await db.send(new ScanCommand({ TableName: TABLA_CARGAS, ExclusiveStartKey: clave }));
      items.push(...(r.Items ?? []));
      clave = r.LastEvaluatedKey;
    } while (clave);
  }
  if (q.tipo) items = items.filter((i) => i.tipo === q.tipo);
  items.sort((a, b) => String(b.creadoEn ?? "").localeCompare(String(a.creadoEn ?? "")));
  return responder(200, { items });
}

async function obtenerPorId(tabla, id, nombre) {
  const r = await db.send(new GetCommand({ TableName: tabla, Key: { id } }));
  if (!r.Item) throw new HttpError(404, `${nombre} no encontrado`);
  return r.Item;
}

async function crearCarga(event) {
  const datos = validarCarga(leerJson(event), true);
  const item = { ...datos, id: randomUUID(), creadoPor: usuario(event), creadoEn: new Date().toISOString() };
  await db.send(new PutCommand({ TableName: TABLA_CARGAS, Item: item }));
  return responder(201, item);
}

async function editarCarga(event) {
  const id = event.pathParameters.id;
  const actual = await obtenerPorId(TABLA_CARGAS, id, "Carga");
  const cambios = validarCarga(leerJson(event), false);
  const item = { ...actual, ...cambios, id, creadoPor: actual.creadoPor, creadoEn: actual.creadoEn,
    editadoPor: usuario(event), editadoEn: new Date().toISOString() };
  await db.send(new PutCommand({ TableName: TABLA_CARGAS, Item: item }));
  return responder(200, item);
}

// ---------- Clientes ----------
function validarCliente(body, esNuevo) {
  const c = { nombre: texto(body.nombre, 200), rut: texto(body.rut, 30),
    contacto: texto(body.contacto, 200), email: texto(body.email, 200) };
  if ((esNuevo || c.nombre !== undefined) && !c.nombre) throw new HttpError(400, "nombre es obligatorio");
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));
}

async function listarClientes() {
  const items = [];
  let clave;
  do {
    const r = await db.send(new ScanCommand({ TableName: TABLA_CLIENTES, ExclusiveStartKey: clave }));
    items.push(...(r.Items ?? []));
    clave = r.LastEvaluatedKey;
  } while (clave);
  items.sort((a, b) => String(a.nombre ?? "").localeCompare(String(b.nombre ?? "")));
  return responder(200, { items });
}

// ---------- Fotos ----------
async function urlSubida(event) {
  const { carpeta, contentType } = leerJson(event);
  if (!CARPETAS.includes(carpeta)) throw new HttpError(400, "carpeta debe ser guias o carga");
  if (contentType !== "image/jpeg") throw new HttpError(400, "contentType debe ser image/jpeg");
  const key = `${carpeta}/${randomUUID()}.jpg`;
  const url = await getSignedUrl(s3,
    new PutObjectCommand({ Bucket: BUCKET_FOTOS, Key: key, ContentType: contentType }),
    { expiresIn: EXPIRA_SEG });
  return responder(200, { url, key, expiraEnSegundos: EXPIRA_SEG });
}

async function urlVer(event) {
  const key = event.queryStringParameters?.key;
  if (!claveFoto(key)) throw new HttpError(400, "key no es una ruta válida (guias/ o carga/)");
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET_FOTOS, Key: key }),
    { expiresIn: EXPIRA_SEG });
  return responder(200, { url, expiraEnSegundos: EXPIRA_SEG });
}

// ---------- Rutas ----------
const rutas = {
  "GET /cargas": async (e) => { admin_u_operador(e); return listarCargas(e); },
  "GET /cargas/{id}": async (e) => { admin_u_operador(e); return responder(200, await obtenerPorId(TABLA_CARGAS, e.pathParameters.id, "Carga")); },
  "POST /cargas": async (e) => { admin_u_operador(e); return crearCarga(e); },
  "PUT /cargas/{id}": async (e) => { admin_u_operador(e); return editarCarga(e); },
  "DELETE /cargas/{id}": async (e) => {
    soloAdmin(e);
    await obtenerPorId(TABLA_CARGAS, e.pathParameters.id, "Carga");
    await db.send(new DeleteCommand({ TableName: TABLA_CARGAS, Key: { id: e.pathParameters.id } }));
    return responder(200, { borrado: e.pathParameters.id });
  },
  "GET /clientes": async (e) => { admin_u_operador(e); return listarClientes(); },
  "POST /clientes": async (e) => {
    soloAdmin(e);
    const item = { ...validarCliente(leerJson(e), true), id: randomUUID(), creadoEn: new Date().toISOString() };
    await db.send(new PutCommand({ TableName: TABLA_CLIENTES, Item: item }));
    return responder(201, item);
  },
  "PUT /clientes/{id}": async (e) => {
    soloAdmin(e);
    const id = e.pathParameters.id;
    const actual = await obtenerPorId(TABLA_CLIENTES, id, "Cliente");
    const item = { ...actual, ...validarCliente(leerJson(e), false), id };
    await db.send(new PutCommand({ TableName: TABLA_CLIENTES, Item: item }));
    return responder(200, item);
  },
  "DELETE /clientes/{id}": async (e) => {
    soloAdmin(e);
    await obtenerPorId(TABLA_CLIENTES, e.pathParameters.id, "Cliente");
    await db.send(new DeleteCommand({ TableName: TABLA_CLIENTES, Key: { id: e.pathParameters.id } }));
    return responder(200, { borrado: e.pathParameters.id });
  },
  "POST /fotos/url-subida": async (e) => { admin_u_operador(e); return urlSubida(e); },
  "GET /fotos/url-ver": async (e) => { admin_u_operador(e); return urlVer(e); },
};

export const handler = async (event) => {
  try {
    const ruta = rutas[event.routeKey];
    if (!ruta) throw new HttpError(404, "Ruta no encontrada");
    return await ruta(event);
  } catch (err) {
    if (err instanceof HttpError) return responder(err.status, { error: err.message });
    console.error("Error interno:", err?.name, err?.message);
    return responder(500, { error: "Error interno" });
  }
};
