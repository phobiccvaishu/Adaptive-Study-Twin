import { useEffect, useState } from 'react';
import { Network, LineChart as LineIcon, PenTool, Globe, ExternalLink, X, Check, ImagePlus, Square, Loader2 } from 'lucide-react';
import { llm } from '../../llm';
import { store, errorText } from '../../data/store';
import { validateMermaid } from '../../utils/diagram';
import { generateDiagram } from '@shared/diagram.js';
import { generateGraph } from '@shared/graph.js';
import { generateIllustration, svgDataUrl } from '@shared/illustration.js';
import { writeImagePrompt, IMAGE_MODEL } from '@shared/imageModels.js';
import ImageModelCard from '../ImageModelCard';
import { useImageModel } from '../../llm/useImageModel';
import VisualGenerator from './VisualGenerator';
import GraphChart from './GraphChart';

const webBridge = () => (typeof window !== 'undefined' ? window.studyTwinNative?.web : null);
const tool = 'btn-ghost btn-sm';
const link = 'underline decoration-line underline-offset-2 hover:text-ink hover:decoration-current';

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/** The reference shown under every web picture: title, author, licence (link), source (link). */
export const ImageReference = ({ image }) => (
  <figcaption className="mt-2 text-xs leading-relaxed text-muted" data-testid="image-reference">
    <span className="text-ink">“{image.title}”</span>
    {image.author ? <> by {image.author}</> : <> (author not stated on the source page)</>}
    {image.license && (
      <>
        {', '}
        {image.licenseUrl
          ? <a href={image.licenseUrl} target="_blank" rel="noreferrer noopener" className={link}>{image.license}</a>
          : image.license}
      </>
    )}
    {', via '}
    <a href={image.sourceUrl} target="_blank" rel="noreferrer noopener" className={`inline-flex items-center gap-0.5 ${link}`}>
      {image.provider || 'Wikimedia Commons'} <ExternalLink size={11} />
    </a>
  </figcaption>
);

const Figure = ({ testId, children }) => (
  <figure className="card w-full p-3" data-testid={testId}>{children}</figure>
);

const SavedImage = ({ visual, testId, children }) => {
  const [loaded, setLoaded] = useState({ id: null, src: null, error: null });
  useEffect(() => {
    let alive = true;
    store.getImages([visual.imageId])
      .then(([img]) => alive && setLoaded({ id: visual.imageId, src: img?.dataUrl || null, error: img ? null : 'Picture missing' }))
      .catch((e) => alive && setLoaded({ id: visual.imageId, src: null, error: errorText(e) }));
    return () => { alive = false; };
  }, [visual.imageId]);
  const current = loaded.id === visual.imageId ? loaded : { src: null, error: null };
  return (
    <Figure testId={testId}>
      {current.src
        ? <img src={current.src} alt={visual.title || visual.prompt} className="max-h-[420px] w-full rounded-md bg-subtle object-contain" />
        : <p className="py-6 text-center text-[13px] text-muted">{current.error || 'Loading picture…'}</p>}
      {children}
    </Figure>
  );
};

const SavedWebImage = ({ visual }) => (
  <SavedImage visual={visual} testId="web-image"><ImageReference image={visual} /></SavedImage>
);

/** A picture made on this device: says so, shows the prompt and the model licence. */
const GeneratedImage = ({ visual }) => (
  <SavedImage visual={visual} testId="generated-image">
    <figcaption className="mt-2 text-xs leading-relaxed text-muted" data-testid="generated-reference">
      AI-generated on this device by {visual.model || 'Stable Diffusion 1.5'}
      {visual.seconds ? ` in ${visual.seconds}s` : ''} from: <span className="text-ink">“{visual.prompt}”</span>.{' '}
      <a href={visual.licenceUrl || IMAGE_MODEL.licenceUrl} target="_blank" rel="noreferrer noopener" className={link}>
        {visual.licence || IMAGE_MODEL.licence}
      </a>. Not a real photo; details can be wrong.
    </figcaption>
  </SavedImage>
);

const Illustration = ({ visual }) => (
  <Figure testId="illustration">
    <img src={svgDataUrl(visual.svg)} alt={visual.title || 'Drawn illustration'} className="w-full rounded-md border border-line bg-white" />
    <figcaption className="mt-2 text-xs text-muted">Drawn by your on-device tutor. Check labels against your notes.</figcaption>
  </Figure>
);

export const VisualView = ({ visual }) => {
  if (!visual) return null;
  if (visual.type === 'graph') return <GraphChart spec={visual.data} />;
  if (visual.type === 'illustration') return <Illustration visual={visual} />;
  if (visual.type === 'webimage') return <SavedWebImage visual={visual} />;
  if (visual.type === 'generated') return <GeneratedImage visual={visual} />;
  return <VisualGenerator visual={visual} />;
};

/**
 * On-demand visuals under a tutor answer: diagram, graph, drawn picture (all
 * offline, on this device), an optional generated image, and opt-in real
 * images from Wikimedia Commons. `leading` is rendered first in the toolbar.
 */
const AnswerVisuals = ({ messageId, question, answer, visuals = [], disabled, onChange, leading }) => {
  const online = useOnline();
  const [busy, setBusy] = useState(null); // 'flowchart' | 'graph' | 'illustration' | 'search'
  const [error, setError] = useState(null);
  const [search, setSearch] = useState(null); // { query, results, saved: Set<index> }
  const imageModel = useImageModel();
  const [gen, setGen] = useState(null); // { stage: 'setup'|'prompt'|'ready'|'running', prompt, progress, requestId }
  const has = (type) => visuals.some((v) => v.type === type);
  const input = { question, answer };

  const add = async (visual) => {
    const next = await store.addMessageVisual(messageId, visual);
    onChange(next);
  };

  const run = async (kind, make) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      await add(await make());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const drawDiagram = () => run('flowchart', async () => ({ type: 'flowchart', data: { code: await generateDiagram(llm, input, validateMermaid) } }));
  const drawGraph = () => run('graph', async () => ({ type: 'graph', data: await generateGraph(llm, input) }));
  const drawPicture = () => run('illustration', async () => {
    const { svg } = await generateIllustration(llm, input, { DOMParser: window.DOMParser, XMLSerializer: window.XMLSerializer });
    return { type: 'illustration', title: question.slice(0, 120), svg };
  });

  const findImages = async (query) => {
    const q = query.trim();
    if (!q || busy) return;
    setBusy('search');
    setError(null);
    try {
      const results = await webBridge().searchImages(q, { limit: 4 });
      setSearch({ query: q, results, saved: new Set() });
      if (!results.length) setError('No openly licensed pictures found on Wikimedia Commons. Try other words.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const keep = async (index) => {
    const img = search.results[index];
    try {
      const [imageId] = await store.saveImages([img]);
      await add({
        type: 'webimage', imageId, provider: img.provider, title: img.title, author: img.author,
        license: img.license, licenseUrl: img.licenseUrl, sourceUrl: img.sourceUrl,
      });
      setSearch((s) => ({ ...s, saved: new Set([...s.saved, index]) }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const canSearch = Boolean(webBridge());

  // Optional on-device picture model: the tutor writes a prompt, the student can edit it, then sd-cli draws it.
  const openGenerate = async () => {
    setError(null);
    const status = await imageModel.refresh();
    if (status?.state !== 'installed') { setGen({ stage: 'setup' }); return; }
    setGen({ stage: 'prompt' });
    try {
      const prompt = await writeImagePrompt(llm, input);
      setGen({ stage: 'ready', prompt });
    } catch (e) {
      setGen({ stage: 'ready', prompt: question.slice(0, 120) });
      setError(`Could not write a picture description (${errorText(e)}). Edit it below.`);
    }
  };

  const createImage = async (prompt) => {
    const requestId = `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setError(null);
    setGen({ stage: 'running', prompt, requestId, progress: null });
    const off = imageModel.api.onProgress((p) => {
      if (p.requestId === requestId) setGen((g) => (g?.requestId === requestId ? { ...g, progress: p } : g));
    });
    try {
      const out = await imageModel.api.generate(requestId, { prompt });
      const [imageId] = await store.saveImages([{
        provider: 'generated', title: prompt.slice(0, 300), author: IMAGE_MODEL.name, license: IMAGE_MODEL.licence,
        licenseUrl: IMAGE_MODEL.licenceUrl, sourceUrl: IMAGE_MODEL.licenceUrl, mime: out.mime, data: out.data,
      }]);
      await add({ type: 'generated', imageId, prompt, model: 'Stable Diffusion 1.5', licence: IMAGE_MODEL.licence, licenceUrl: IMAGE_MODEL.licenceUrl, seconds: out.seconds });
      setGen(null);
    } catch (e) {
      setGen({ stage: 'ready', prompt });
      setError(errorText(e));
    } finally {
      off();
    }
  };

  const off = Boolean(busy) || disabled;
  const label = (kind, idle, working) => (busy === kind ? <><Loader2 size={14} className="animate-spin" /> {working}</> : idle);

  return (
    <div className="space-y-3">
      <div className="-ml-2 flex flex-wrap items-center gap-0.5">
        {leading}
        {leading && <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />}
        {!has('flowchart') && (
          <button type="button" onClick={drawDiagram} disabled={off} className={tool}>
            {label('flowchart', <><Network size={14} /> Draw diagram</>, 'Drawing…')}
          </button>
        )}
        {!has('graph') && (
          <button type="button" onClick={drawGraph} disabled={off} className={tool}>
            {label('graph', <><LineIcon size={14} /> Draw graph</>, 'Plotting…')}
          </button>
        )}
        {!has('illustration') && (
          <button type="button" onClick={drawPicture} disabled={off} className={tool}>
            {label('illustration', <><PenTool size={14} /> Draw picture</>, 'Drawing…')}
          </button>
        )}
        {imageModel.available && !gen && (
          <button type="button" onClick={openGenerate} disabled={off} className={tool}
            title="Make a realistic picture on this computer (optional picture model)">
            <ImagePlus size={14} /> Generate image
          </button>
        )}
        {canSearch && !search && (
          <button type="button" onClick={() => setSearch({ query: question.slice(0, 80), results: null, saved: new Set() })}
            disabled={off || !online} className={tool}
            title={online ? 'Search Wikimedia Commons for real, openly licensed pictures' : 'Needs internet'}>
            <Globe size={14} /> {online ? 'Find real images' : 'Real images need internet'}
          </button>
        )}
      </div>

      {error && <p className="error-text" role="status">{error}</p>}

      {gen?.stage === 'setup' && (
        <ImageModelCard model={imageModel} onClose={() => setGen(null)} />
      )}
      {gen?.stage === 'setup' && imageModel.status?.state === 'installed' && (
        <button type="button" onClick={openGenerate} className="btn-primary btn-sm"><ImagePlus size={14} /> Continue: generate image</button>
      )}
      {gen && gen.stage !== 'setup' && (
        <div className="card space-y-3 p-4" data-testid="image-generate">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-ink">Generate an image</p>
            {gen.stage !== 'running' && (
              <button type="button" aria-label="Close picture generator" onClick={() => setGen(null)} className="icon-btn h-7 w-7"><X size={15} /></button>
            )}
          </div>
          {gen.stage === 'prompt' && <p className="flex items-center gap-2 text-[13px] text-muted"><Loader2 size={14} className="animate-spin" /> Writing a picture description…</p>}
          {gen.stage === 'ready' && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); createImage(String(new FormData(e.currentTarget).get('prompt') || '')); }}>
              <input name="prompt" defaultValue={gen.prompt} maxLength={300} aria-label="Picture description" className="input flex-1" />
              <button type="submit" className="btn-primary"><ImagePlus size={15} /> Create picture</button>
            </form>
          )}
          {gen.stage === 'ready' && <p className="hint">Edit the description if you like. Takes about 2–4 minutes on this computer.</p>}
          {gen.stage === 'running' && (
            <div className="space-y-2">
              <p className="text-[13px] text-ink">Making “{gen.prompt}”</p>
              <div className="progress">
                <div style={{ width: `${gen.progress ? Math.round((gen.progress.step / gen.progress.total) * 100) : 3}%` }} />
              </div>
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{gen.progress ? `Step ${gen.progress.step} of ${gen.progress.total}` : 'Loading the picture model…'}</span>
                <button type="button" onClick={() => imageModel.api.cancel(gen.requestId)} className="btn-ghost btn-sm">
                  <Square size={12} /> Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {search && (
        <div className="card space-y-3 p-4" data-testid="image-search">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-ink">Real images from Wikimedia Commons</p>
            <button type="button" aria-label="Close image search" onClick={() => setSearch(null)} className="icon-btn h-7 w-7"><X size={15} /></button>
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); findImages(new FormData(e.currentTarget).get('q') || ''); }}>
            <input name="q" defaultValue={search.query} maxLength={200} aria-label="Image search words" className="input flex-1" />
            <button type="submit" disabled={Boolean(busy) || !online} className="btn-secondary">
              {busy === 'search' ? <><Loader2 size={15} className="animate-spin" /> Searching…</> : 'Search'}
            </button>
          </form>
          <p className="hint">
            Only these search words are sent to Wikimedia Commons. Pictures you keep are saved on this computer with their reference and work offline.
          </p>
          {search.results?.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {search.results.map((img, k) => (
                <figure key={k} className="flex flex-col rounded-md border border-line p-2" data-testid="image-result">
                  <img src={`data:${img.mime};base64,${img.data}`} alt={img.title} className="h-40 w-full rounded bg-subtle object-contain" />
                  <ImageReference image={img} />
                  <button type="button" onClick={() => keep(k)} disabled={search.saved.has(k)} className="btn-secondary btn-sm mt-2 self-start">
                    <Check size={14} /> {search.saved.has(k) ? 'Saved' : 'Keep with this answer'}
                  </button>
                </figure>
              ))}
            </div>
          )}
        </div>
      )}

      {visuals.map((v, k) => <VisualView key={k} visual={v} />)}
    </div>
  );
};

export default AnswerVisuals;
