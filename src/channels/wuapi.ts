/**
 * WhatsApp por wuapi.dev — el canal que coordina la plática con la gente.
 *
 * wuapi liga un número como dispositivo (igual que WhatsApp Web). Cada
 * proyecto de Gossip puede tener UNA línea: su `accountId` vive en
 * `projects.metadata.whatsapp.accountId`. Con eso:
 *   - lo que escriben entra por webhook a Chats (app/api/webhooks/wuapi),
 *   - se contesta desde Chats (lo escribe una persona, nunca un bot),
 *   - y las piezas del Estudio pueden salir al Estado de WhatsApp.
 *
 * Ligar un número NUEVO cuesta en el plan de wuapi, así que solo se permite
 * con WUAPI_NUEVAS_LINEAS=si. Ligar una línea que ya existe en la cuenta no
 * cuesta y lo hace el admin.
 */
import { Wuapi } from '@wuapidev/sdk';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { campaigns, type Project } from '../db/schema';
import type { PublishInput, PublishResult } from './base';

let _cliente: Wuapi | null = null;

export function wuapiListo(): boolean {
  return !!(process.env.WUAPI_API_KEY || '').trim();
}

export function nuevasLineasPermitidas(): boolean {
  return (process.env.WUAPI_NUEVAS_LINEAS || '').toLowerCase() === 'si';
}

function cliente(): Wuapi {
  if (!_cliente) _cliente = new Wuapi({ apiKey: process.env.WUAPI_API_KEY });
  return _cliente;
}

type Meta = { whatsapp?: { accountId?: string; ligadaPor?: string; ligadaEn?: string } } & Record<string, unknown>;

export function cuentaDe(project: Project): string | null {
  const m = (project.metadata ?? {}) as Meta;
  return m.whatsapp?.accountId ?? null;
}

export interface LineaWhatsApp {
  accountId: string;
  telefono: string | null;
  nombre: string | null;
  estado: string;
  qr: string | null;
}

function aLinea(a: Record<string, unknown>): LineaWhatsApp {
  return {
    accountId: String(a.id),
    telefono: (a.phone as string) ?? null,
    nombre: ((a.profileName as string) || (a.name as string)) ?? null,
    estado: String(a.status ?? 'desconocido'),
    qr: (a.qrCodeUrl as string) ?? null,
  };
}

/** La línea del proyecto, con su estado de hoy. `null` si no tiene. */
export async function lineaDelProyecto(project: Project): Promise<LineaWhatsApp | null> {
  const id = cuentaDe(project);
  if (!id || !wuapiListo()) return null;
  const a = await cliente().accounts.get(id);
  return aLinea(a as unknown as Record<string, unknown>);
}

/** Las líneas que ya existen en la cuenta de wuapi (para que el admin elija). */
export async function lineasDisponibles(): Promise<LineaWhatsApp[]> {
  if (!wuapiListo()) return [];
  const lista = await cliente().accounts.list().toArray(50);
  return lista.map((a) => aLinea(a as unknown as Record<string, unknown>));
}

async function guardarCuenta(project: Project, accountId: string | null, quien: string) {
  const m = { ...((project.metadata ?? {}) as Meta) };
  if (accountId) m.whatsapp = { accountId, ligadaPor: quien, ligadaEn: new Date().toISOString() };
  else delete m.whatsapp;
  await db.update(campaigns).set({ metadata: m, updatedAt: new Date() }).where(eq(campaigns.id, project.id));
}

/** Liga al proyecto una línea que ya existe. No crea nada en wuapi. */
export async function ligarLinea(project: Project, accountId: string, quien: string) {
  const a = await cliente().accounts.get(accountId);
  await guardarCuenta(project, a.id, quien);
  return aLinea(a as unknown as Record<string, unknown>);
}

export async function desligarLinea(project: Project, quien: string) {
  await guardarCuenta(project, null, quien);
}

/**
 * Número NUEVO por QR. Solo con WUAPI_NUEVAS_LINEAS=si, porque cada línea
 * cuesta en el plan de wuapi.
 */
export async function nuevaLinea(project: Project, quien: string): Promise<LineaWhatsApp> {
  if (!nuevasLineasPermitidas()) {
    throw new Error('Las líneas nuevas de WhatsApp las activa tu agencia. Pídeselo y te la dejan lista.');
  }
  const w = cliente();
  const [lugar] = await w.proxyLocations.list({ country: 'MX' }).toArray(1);
  if (!lugar) throw new Error('wuapi no tiene salida en México ahorita.');
  const a = await w.accounts.create({
    name: project.name,
    proxyLocation: { country: lugar.country, city: lugar.city },
    metadata: { gossip: project.id },
  } as never);
  await guardarCuenta(project, a.id, quien);
  const conQr = await w.accounts.waitForQrCode(a.id).catch(() => a);
  return aLinea(conQr as unknown as Record<string, unknown>);
}

/** El proyecto dueño de una línea (para el webhook). */
export async function proyectoPorCuenta(accountId: string): Promise<Project | null> {
  const filas = await db
    .select()
    .from(campaigns)
    .where(sql`${campaigns.metadata} -> 'whatsapp' ->> 'accountId' = ${accountId}`)
    .limit(1);
  return filas[0] ?? null;
}

/** Manda un texto por la línea del proyecto. Lo escribe una persona. */
export async function enviarTexto(project: Project, to: string, texto: string): Promise<string> {
  const accountId = cuentaDe(project);
  if (!accountId) throw new Error('Este proyecto no tiene WhatsApp ligado.');
  const m = await cliente().messages.send({ accountId, to, type: 'text', text: texto } as never);
  return m.id;
}

/** Publica una pieza en el Estado de WhatsApp de la línea del proyecto. */
export async function publicarEnEstado(project: Project, input: PublishInput): Promise<PublishResult> {
  const accountId = cuentaDe(project);
  if (!accountId) throw new Error('Este proyecto no tiene WhatsApp ligado. Conéctalo en Conexiones.');
  const media = input.media ?? null;
  const esVideo = !!media && /\.(mp4|mov|webm)(\?|$)/i.test(media);
  const cuerpo = media
    ? { type: esVideo ? 'video' : 'image', media: { url: media }, text: input.texto.slice(0, 4000) }
    : { type: 'text', text: input.texto.slice(0, 4000), backgroundColor: '#2F49E3' };
  const m = await cliente().stories.create(accountId, cuerpo as never);
  return { toolkit: 'whatsapp', id: m.id, url: null, mediaPublicada: !!media };
}
