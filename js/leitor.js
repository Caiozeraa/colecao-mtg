// Leitor de texto (Tesseract, dentro do app). É o único arquivo que sabe qual leitor está sendo usado:
// num app nativo, só ele precisa ser trocado.
let pronto;
const caminho = f => new URL('ocr/' + f, location.href).href;

function carregarScript() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = caminho('tesseract.min.js');
    s.onload = ok;
    s.onerror = () => { s.remove(); erro(new Error('O leitor de texto não carregou.')); };
    document.head.append(s);
  });
}

export function preparar() {
  return pronto ||= (async () => {
    await carregarScript();
    const w = await window.Tesseract.createWorker('eng', 1, {
      workerPath: caminho('worker.min.js'), corePath: caminho('tesseract-core-simd-lstm.wasm.js'), langPath: caminho('').replace(/\/$/, ''),
      workerBlobURL: false, cacheMethod: 'none', gzip: true, errorHandler: e => console.error(e),
    });
    await w.setParameters({ tessedit_pageseg_mode: '6' });
    return w;
  })().catch(e => { pronto = null; throw e; });
}

const LETRAS = { numero: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/ ', nome: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ',-" };
let tipoAtual;
export async function ler(canvas, tipo) {
  const w = await preparar();
  if (tipo !== tipoAtual) await w.setParameters({ tessedit_char_whitelist: LETRAS[tipoAtual = tipo] });
  return (await w.recognize(canvas)).data.text;
}
