/* md2docs export icons (same artwork as vscode-extension/media). */
type Props = { className?: string };

const Badge = ({ className, color, letters }: Props & { color: string; letters: string }) => (
  <svg viewBox="0 0 16 16" fill="none" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M3.5 7V1.5h6.2L12.500 4.300V7" stroke="currentColor" />
    <path d="M5 6V3l1.3 1.6L7.600 3v3M10 3v2.800M8.900 4.900L10 6l1.100-1.100" stroke="currentColor" />
    <rect y="8" width="16" height="8" rx="1.5" fill={color} />
    <path d={letters} stroke="#fff" strokeWidth="1.1" />
  </svg>
);

export const WordIcon = ({ className }: Props) => (
  <Badge className={className} color="#2563eb" letters="M2 9.800h1.100c2.100 0 2.100 4.400 0 4.400h-1.100zM6.6 11.300c0-2 2.800-2 2.800 0v1.400c0 2-2.800 2-2.800 0zM13.899999999999999 10.300c-.8-1.100-2.700-.700-2.700 1.100v1.200c0 1.800 1.900 2.200 2.700 1.100" />
);
export const PdfIcon = ({ className }: Props) => (
  <Badge className={className} color="#dc2626" letters="M2 14.500V9.800h1.400c1.800 0 1.800 2.500 0 2.500H2M6.6 9.800h1.100c2.100 0 2.100 4.400 0 4.400h-1.100zM11.2 14.500V9.800h2.700M11.2 12.100h2.100" />
);
export const HtmlIcon = ({ className }: Props) => (
  <Badge className={className} color="#059669" letters="M4.500 10L2.300 12l2.200 2M11.500 10l2.200 2-2.200 2M9 9.700l-2 4.600" />
);
