interface MetroLogoProps {
  className?: string;
}

export default function MetroLogo({ className = "h-8 w-8" }: MetroLogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#0F172A" />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="14.5"
        stroke="#38BDF8"
        strokeOpacity="0.45"
        strokeWidth="2.5"
      />
      <path
        d="M16 46V19.5C16 18.6716 16.6716 18 17.5 18H21.2C21.8414 18 22.4119 18.4075 22.6194 19.0145L32 37.8L41.3806 19.0145C41.5881 18.4075 42.1586 18 42.8 18H46.5C47.3284 18 48 18.6716 48 19.5V46"
        stroke="#FFFFFF"
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="46.5" r="3.5" fill="#38BDF8" />
    </svg>
  );
}
