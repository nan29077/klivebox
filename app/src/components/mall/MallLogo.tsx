/** 폐쇄몰 전용 IZ:BEAU / K BRAND MALL 로고. */
export default function MallLogo({
  className = "h-8 w-auto",
  tone = "light",
}: {
  className?: string;
  tone?: "light" | "dark";
}) {
  return (
    <img
      src={`/klivebox/mall-${tone}.svg`}
      width={208}
      height={48}
      alt="K 브랜드몰"
      className={`max-w-full object-contain ${className}`}
      decoding="async"
    />
  );
}
