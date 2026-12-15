// Verification and invitation links render without scripts or external resources.
import { productUpper } from "../brand/customer-brand";
export const signupActionDesign = `color: white; border: 1px solid #4db8ff;
  background: #0751e5 linear-gradient(165deg,#087bdc,#0751e5); border-radius: 12px;
  box-shadow: inset 0 1px 0 #a3eaff44; font-weight: 700;`;
export const signupLinkDesign = `
  * { box-sizing: border-box; }
  html { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; padding: clamp(24px,7vw,76px) 16px; color: #f5f9ff;
    font: 16px/1.5 system-ui,sans-serif; background: radial-gradient(ellipse at 0 0,#104475,transparent 40%),
    radial-gradient(ellipse at 100% 0,#133b68,transparent 40%),#030c1f; }
  header { text-align: center; margin: 0 auto 22px; }
  header strong { display: block; font-size: 2.3rem; font-weight: 900; font-style: italic; letter-spacing: -.06em; }
  header small { color: #c1d9f3; letter-spacing: .18em; text-transform: uppercase; font-size: .68rem; }
  main { margin: auto; max-width: 520px; padding: clamp(22px, 5vw, 38px); border: 1px solid #367dc0;
    border-radius: 22px; background: linear-gradient(140deg,#102746,#071630); }
  h1 { font-size: clamp(1.65rem,5vw,2.25rem); line-height: 1.15; letter-spacing: -.035em; margin: 0; }
  p { color: #d2dfed; overflow-wrap: anywhere; }
  p:last-child { margin-bottom: 0; }
  button { cursor: pointer; width: 100%; min-height: 48px; font: inherit; ${signupActionDesign} }
  a { display: inline-block; padding-block: 10px; color: #74edff; text-underline-offset: .2em; }
  :focus-visible { outline: 3px solid #89f3ff; outline-offset: 3px; }
`;
export const signupLinkBrand = `<header><strong>${productUpper}</strong><small>Fantasy sports collectibles</small></header>`;
