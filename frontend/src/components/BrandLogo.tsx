import { useTheme } from '../app/theme';

export function BrandLogo({ darkSurface }: { darkSurface?: boolean }) {
  const { theme } = useTheme();
  const source = darkSurface || theme === 'dark' ? '/brand/logo-white.svg' : '/brand/logo-dark.svg';

  return <span className="famo-logo">
    <img src={source} alt="FAMO" width={410} height={104} />
  </span>;
}
