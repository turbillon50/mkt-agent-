import './globals.css';
import { ClerkProvider } from '@clerk/nextjs';
import { esMX } from '@clerk/localizations';
import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, Schibsted_Grotesk } from 'next/font/google';

const texto = Instrument_Sans({ subsets: ['latin'], variable: '--font-texto', display: 'swap' });
const titulo = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-titulo', display: 'swap' });
import { isClerkConfigured } from '@/lib/clerk-config';
import { PWABoot } from '@/components/pwa';
import { ToastProvider } from '@/components/ui/toast-provider';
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
            <span className="gs-g">G</span>
            <span className="gs-nombre">Gossip</span>
          </div>
          <span className="gs-linea"><span /></span>
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(sessionStorage.getItem('gossip:splash')){document.getElementById('gossip-splash').remove()}else{sessionStorage.setItem('gossip:splash','1')}}catch(e){}`,
          }}
        />
        <ToastProvider>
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
