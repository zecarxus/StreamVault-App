interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 34, className = '' }: BrandLogoProps) {
  return (
    <img
      src="/pwa-192x192.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={className}
      style={{ borderRadius: Math.max(6, Math.round(size * 0.18)), objectFit: 'cover' }}
    />
  );
}
