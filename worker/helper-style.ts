// Some older releases contain only native HTML controls. Give those an
// in-chat presentation without imposing the guide's layout on authored apps.
export function fallbackHelperStyle(html: string) {
  if (/<style(?:\s|>)|<link\b[^>]*\bstylesheet\b|\sstyle\s*=/i.test(html)) return '';
  return `<style>@layer chat-helper {
    :root { color-scheme:light; font:100%/1.5 system-ui,sans-serif; color:#173e34; background:#f9faf5; }
    *,*::before,*::after { box-sizing:border-box; }
    body { max-width:42rem; margin:0 auto; padding:clamp(1rem,4vw,2rem); overflow-wrap:anywhere; }
    h1,h2 { font-family:Georgia,serif; line-height:1.15; font-weight:500; margin:0 0 .65em; }
    h1 { font-size:clamp(1.6rem,5vw,2.6rem); }
    p { margin:.5rem 0 1rem; }
    form,fieldset { display:grid; gap:.8rem; }
    fieldset { min-width:0; border:1px solid #bdcfc4; border-radius:.65rem; padding:1rem; }
    input,select,textarea,button { max-width:100%; font:inherit; accent-color:#285c47; }
    input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),select,textarea {
      padding:.55rem .7rem; border:1px solid #829b8c; border-radius:.45rem; background:white; color:inherit;
    }
    button,input[type=submit] { padding:.6rem 1rem; border:0; border-radius:.5rem; background:#194d3e; color:white; cursor:pointer; }
    output { color:#184b37; font-weight:650; font-variant-numeric:tabular-nums; }
    :focus-visible { outline:3px solid #a8600d; outline-offset:3px; }
  }</style>`;
}
