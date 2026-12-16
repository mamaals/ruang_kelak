import Image from 'next/image';

const photographs = {
  landing: { file: 'landing-memory.jpg', alt: 'Friends looking through photographs around a table' },
  login: { file: 'login-reflection.jpg', alt: 'Hands opening a letter next to a photograph' },
  register: { file: 'register-assembly.jpg', alt: 'An open keepsake box with a notebook and a camera' },
};

export function PolaroidCollage({ variant }: { variant: keyof typeof photographs }) {
  const photo = photographs[variant];
  const isLanding = variant === 'landing';
  return (
    <div className="polaroid-collage" data-variant={variant}>
      <figure className="polaroid-card">
        <div className="polaroid-photo">
          <Image src={'/images/' + photo.file} alt={photo.alt} fill priority sizes="(max-width: 767px) 75vw, 32vw" />
        </div>
        <figcaption>The ordinary days.<small>DEC 2026</small></figcaption>
      </figure>
      <figure className="polaroid-letter">
        {isLanding && <small>Dear future us,</small>}
        <blockquote>{isLanding ? 'A little piece of today, for the people we’ll become.' : 'For yourself, or the people you love.'}</blockquote>
        <small>With love, from today.</small>
      </figure>
      {isLanding && <figure className="voice-card">
        <figcaption><span>A voice from today</span><small>02:48</small></figcaption>
        <div className="voice-waveform" aria-hidden="true">
          <Image src="/icons/voice-microphone.svg" alt="" width={28} height={38} unoptimized />
          <Image src="/icons/voice-waveform-start.svg" alt="" width={120} height={39} unoptimized />
          <Image src="/icons/voice-waveform-end.svg" alt="" width={115} height={39} unoptimized />
        </div>
      </figure>}
    </div>
  );
}
