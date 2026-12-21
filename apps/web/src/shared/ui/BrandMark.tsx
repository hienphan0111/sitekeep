import { PRODUCT_NAME } from "../../app/brand";

/** Use the NNI monogram for compact controls and the full company logo on sign-in. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return <img className="brand-mark" width={size} height={size} alt="" src="/icons/icon-192.png?v=nni1" />;
}

export function CompanyLogo() {
  return (
    <svg className="nni-company" viewBox="0 160 2000 580" aria-hidden="true">
      <image href="/brand/nni.png" width="2000" height="899" />
    </svg>
  );
}

export function BrandName({ edition }: { edition?: string }) {
  return (
    <span className="brand-name">
      {PRODUCT_NAME}
      {edition && <span className="brand-edition">{edition}</span>}
    </span>
  );
}
