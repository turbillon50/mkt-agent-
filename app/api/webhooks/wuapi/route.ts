import { NextRequest, NextResponse } from 'next/server';
import { verifyWebhook } from '@wuapidev/sdk';

/**
 * Lo que pasa en las líneas de WhatsApp (wuapi) entra aquí y cae en Chats.
 * Se verifica la firma (`Wuapi-Signature`) con el secreto del endpoint; sin
 * firma buena no se toca la base. Nadie contesta solo: solo se guarda.
 */
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const secreto = process.env.WUAPI_WEBHOOK_SECRET || '';
  if (!secreto) return NextResponse.json({ ok: false, error: 'sin secreto' }, { status: 503 });
  const crudo = await req.text();
  let evento: { type: string; data: { object: Record<string, unknown> } };
  try {
    evento = (await verifyWebhook(crudo, req.headers.get('wuapi-signature'), secreto)) as never;
  } catch {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  if (evento.type === 'message.received' || evento.type === 'message.sent') {
    const m = evento.data.object;
    if (m.chatType && m.chatType !== 'individual' && m.chatType !== 'user') {
      return NextResponse.json({ ok: true, ignorado: 'no es un chat de persona' });
    }
    const { proyectoPorCuenta } = await import('@/src/channels/wuapi');
    const project = await proyectoPorCuenta(String(m.accountId));
    if (!project) return NextResponse.json({ ok: true, ignorado: 'línea sin proyecto' });
    const { guardarWhatsApp } = await import('@/src/projects/bandeja-social');
    await guardarWhatsApp(project, {
      id: String(m.id),
      chatId: String(m.chatId),
      contacto: String(m.direction === 'inbound' ? m.from : m.to),
      entrante: m.direction === 'inbound',
      texto: (m.text as string) || (m.type ? `[${String(m.type)}]` : ''),
      nombre: (m.profileName as string) || null,
      cuando: m.createdAt ? new Date(String(m.createdAt)) : new Date(),
    });
  }
  return NextResponse.json({ ok: true });
}
