interface BrandLogoProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

function splitTwoTone(rawName: string): [string, string] {
  const clean = (rawName || 'AquaKey').trim() || 'AquaKey';
  const spaceIdx = clean.indexOf(' ');
  if (spaceIdx > 0) {
    return [clean.slice(0, spaceIdx), clean.slice(spaceIdx)];
  }
  // Split camelCase names like "AquaKey" -> ["Aqua", "Key"]
  const camelMatch = clean.match(/^([A-Z]?[a-z0-9]+)([A-Z].*)$/);
  if (camelMatch) {
    return [camelMatch[1], camelMatch[2]];
  }
  if (clean.length >= 6) {
    const mid = Math.ceil(clean.length / 2);
    return [clean.slice(0, mid), clean.slice(mid)];
  }
  return [clean, ''];
}

/**
 * Renders the site's real configured name in bold heavy geometric uppercase typography
 * with a crisp two-tone vivid green + cool slate-white split matching the user's reference logo.
 */
export function BrandLogo({ name, size = 'lg' }: BrandLogoProps) {
  const [first, second] = splitTwoTone(name);
  const sizeClass =
    size === 'sm'
      ? 'text-[13px] leading-none'
      : size === 'md'
        ? 'text-lg leading-none'
        : 'text-[22px] leading-none sm:text-[26px]';

  return (
    <span className={`font-logo inline-flex items-baseline select-none whitespace-nowrap ${sizeClass}`}>
      <span className="text-[#16B52F] drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]">{first}</span>
      {second && (
        <span className="text-[#F1F5F9] drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]">{second}</span>
      )}
    </span>
  );
}
