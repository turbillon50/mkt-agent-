'use client';

/**
 * Pinta una pieza según lo que es: imagen, video (MP4) o audio (MP3).
 * Luis, 15-dic: el Estudio ya hace video y voz; antes todo se pintaba como <img>.
 */
export function esVideo(url?: string | null) {
  return !!url && /\.(mp4|mov|webm)(\?|$)/i.test(url);
}
export function esAudio(url?: string | null) {
  return !!url && /\.(mp3|m4a|wav|ogg)(\?|$)/i.test(url);
}

export function Medio({
  url,
  alt,
  className,
  controles = true,
}: {
  url: string;
  alt?: string;
  className?: string;
  controles?: boolean;
}) {
  if (esVideo(url)) {
    return (
      <video
        src={url}
        className={className}
        controls={controles}
        muted={!controles}
        loop
        playsInline
        preload="metadata"
        onMouseEnter={(e) => !controles && e.currentTarget.play().catch(() => undefined)}
        onMouseLeave={(e) => !controles && e.currentTarget.pause()}
      />
    );
  }
  if (esAudio(url)) {
    return (
      <div className={`${className ?? ''} flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#2f49e3] to-[#1b2a8f] p-2 text-white`}>
        <span className="text-2xl" aria-hidden>
          ♪
        </span>
        <audio src={url} controls className="w-full max-w-full" preload="none" />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt ?? ''} title={alt} className={className} />;
}
