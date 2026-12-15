import './globals.css';
import { ClerkProvider } from '@clerk/nextjs';
import { esMX } from '@clerk/localizations';
import type { Metadata, Viewport } from 'next';
import { Schibsted_Grotesk } from 'next/font/google';

const texto = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-texto', display: 'swap' });
const titulo = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-titulo', display: 'swap' });
import { isClerkConfigured } from '@/lib/clerk-config';
import { PWABoot } from '@/components/pwa';
import { ToastProvider } from '@/components/ui/toast-provider';
import { Haptica } from '@/components/haptica';
import { TAMANO_BOOT } from '@/components/tamano-letra';

export const metadata: Metadata = {
  title: 'Gossip — Tu estudio de campañas',
  description: 'Crea, planea y publica tus campañas en cada red, con el estilo de cada una.',
  applicationName: 'Gossip',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'Gossip',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: { telephone: false },
  other: {
    'mobile-web-app-capable': 'yes',
  },
};

export const viewport: Viewport = {
  themeColor: '#f6f7f9',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const body = (
    <html
      lang="es"
      suppressHydrationWarning
      className={`${texto.variable} ${titulo.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: TAMANO_BOOT }} />
      </head>
      <body className="min-h-screen antialiased">
        {/*
          Splash de la casa (Ley de la Casa §1): la marca al centro y una línea
          que carga. Es HTML puro, se pinta en el cuadro cero, sale sola y se
          salta una vez por sesión. Respeta "menos movimiento".
        */}
        <div id="gossip-splash" aria-hidden="true">
          <div className="gs-marca">
            <span
              className="gs-g"
              dangerouslySetInnerHTML={{
                __html: '<svg viewBox="0 0 32 32" width="44" height="44"><defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5B74FF"/><stop offset=".55" stop-color="#2F49E3"/><stop offset="1" stop-color="#1F34B8"/></linearGradient><linearGradient id="i" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3A3E47"/><stop offset="1" stop-color="#121418"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path fill="url(#i)" d="M15 11.5h8.5a5.5 5.5 0 0 1 5.5 5.5v3.5a5.5 5.5 0 0 1-3.2 5v3.1a.6.6 0 0 1-1 .45L21.3 26H15a5.5 5.5 0 0 1-5.5-5.5V17a5.5 5.5 0 0 1 5.5-5.5z"/><path fill="url(#c)" stroke="#fff" stroke-width="1.8" paint-order="stroke" d="M9 3.5h8.5a6 6 0 0 1 6 6v4a6 6 0 0 1-6 6h-5.8l-4.6 3.6a.6.6 0 0 1-1-.47V19A6 6 0 0 1 3 13.5v-4a6 6 0 0 1 6-6z"/><path fill="url(#b)" d="M9 4.6h8.5a4.9 4.9 0 0 1 4.9 4.9v.3c-3 1.3-7.2 1.9-11 1.6-2.9-.2-5-.8-7-1.7a4.9 4.9 0 0 1 4.6-5.1z"/></svg>',
              }}
            />
            <span className="gs-nombre">gossip</span>
          </div>
          <span className="gs-linea"><span /></span>
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(sessionStorage.getItem('gossip:splash')){document.getElementById('gossip-splash').remove()}else{sessionStorage.setItem('gossip:splash','1')}}catch(e){}`,
          }}
        />
        <ToastProvider>
          <Haptica />
          {children}
          <PWABoot />
        </ToastProvider>
      </body>
    </html>
  );
  if (!isClerkConfigured()) return body;
  /**
   * Clerk en español mexicano.
   *
   * `shimmer: false` quita el brillito de carga de los widgets, que no pega con
   * el resto de la app.
   *
   * Sobre el "Secured by Clerk": MEDIDO el 16-sep-2026. Se intentó quitarlo por
   * la Backend API — `PATCH /v1/instance` con `branded:false`, `clerk_branding`
   * y `show_clerk_branding` devuelve **204** las tres veces y el entorno sigue
   * respondiendo `display_config.branded = true`. No se puede desde código en
   * este plan, y taparlo con CSS sería violar los términos de Clerk. Queda
   * declarado como bloqueo de Luis: es un botón del plan, no una línea de aquí.
   */
  return (
    <ClerkProvider localization={esMX} appearance={{ layout: { shimmer: false } }}>
      {body}
    </ClerkProvider>
  );
}
