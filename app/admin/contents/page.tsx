'use client';
import RichEditor from '@/components/RichEditor';
import { useState, useEffect, useTransition } from 'react';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';
import { TOPICS, getSubcat1, getSubcat2, topicSubcat1Key, topicSubcat2Key, type TaxonomyItem } from '@/lib/taxonomy';
import { useMessage } from '@/lib/utils';
import { isImageSrc } from '@/lib/sanitizeHtml';
import PdfField from '@/components/admin/PdfField';
import { isSitePdfUrl } from '@/lib/sitePdfPaths';
import ImageUploadField from '@/components/admin/ImageUploadField';
import { toImagePosition } from '@/lib/imagePosition';
import { TITLE_LAYOUTS, toTitleLayout } from '@/lib/titleLayout';
import TitleBlockEditor from '@/components/admin/TitleBlockEditor';
import {
  type TitleBlock, emptyTitleBlock, parseTitleBlock, serializeTitleBlock,
} from '@/lib/titleBlock';
import { contentPath } from '@/lib/contentPath';

const client = generateClient<Schema>({ authMode: 'userPool' });

// ─── Constants ────────────────────────────────────────────────────────────────

const PUBLIC_TOPICS = ['events', 'resources'];

// Body records for one ContentMeta, looked up through the metaId index.
// (A filtered list() only scans 100 records per call, so it misses bodies
// once the table grows past that.)
async function listBodies(isPublic: boolean, metaId: string) {
  const { data, errors } = isPublic
    ? await client.models.PublicContentBody.listPublicContentBodyByMetaId({ metaId })
    : await client.models.ProtectedContentBody.listProtectedContentBodyByMetaId({ metaId });
  if (errors?.length) throw new Error(errors[0].message);
  return data;
}

// A stored ISO (UTC) time as the local "YYYY-MM-DDTHH:mm" a datetime-local
// input expects. Saving reads the input as local time, so the round trip
// keeps the same wall-clock time.
function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Topics whose pages can have a PDF with a Download button.
const PDF_TOPICS = ['whitepapers', 'resources'];

const PROTECTED_CONTENT_TYPES: Record<string, 'NEWS' | 'TOP10' | 'VIDEOS' | 'WHITEPAPERS'> = {
  news:        'NEWS',
  top10:       'TOP10',
  videos:      'VIDEOS',
  whitepapers: 'WHITEPAPERS',
};

// ─── Types ────────────────────────────────────────────────────────────────────

type MetaRecord = Schema['ContentMeta']['type'];
type View = 'list' | 'create' | 'edit';

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

const emptyForm = {
  // ── ContentMeta fields ──
  title:           '',
  slug:            '',
  intro:           '',
  topic:           '',
  subcat1:         '',
  subcat2:         '',
  date:            new Date().toISOString().split('T')[0],
  isPublished:     true,
  imageUrl:        '',
  imagePosition:   'center',
  titleLayout:     'image-above' as string,
  // New articles use the title block; null = classic title (older articles).
  titleBlock:      emptyTitleBlock() as TitleBlock | null,
  seo: '{"metaTitle": "", "metaDescription": "", "ogTitle": "", "ogDescription": ""}',
  location:        '',
  eventDate:       '',
  // ── ContentBody fields ──
  body:            '',
  s3Key:           '',
  fileKey:         '',
};

function normalizeSeo(value: unknown): string {
  let parsed: unknown = value;
  while (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      break;
    }
  }
  if (typeof parsed === 'object' && parsed !== null) {
    return JSON.stringify(parsed, null, 2);
  }
  return '{"metaTitle": "", "metaDescription": "", "ogTitle": "", "ogDescription": ""}';
}

const formHasPdf = (form: typeof emptyForm) => PDF_TOPICS.includes(form.topic) && isSitePdfUrl(form.fileKey);

/** Ask before publishing a white paper or resource with no text and no PDF. */
function confirmNotEmpty(form: typeof emptyForm): boolean {
  if (!form.isPublished || !PDF_TOPICS.includes(form.topic) || formHasPdf(form)) return true;
  const hasBody = /<img/i.test(form.body) || form.body.replace(/<[^>]*>|&nbsp;/g, '').trim() !== '';
  return hasBody || window.confirm(
    'This has no full content and no PDF, so people who open it will only see the intro. Publish it anyway?'
  );
}

// ─── Small components ─────────────────────────────────────────────────────────

function Toggle({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
      <div
        onClick={() => onChange(!checked)}
        className={`w-10 h-5 rounded-full transition-colors duration-200 flex items-center px-0.5 cursor-pointer ${
          checked ? 'bg-amber-500' : 'bg-slate-200'
        }`}
      >
        <div className={`w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`} />
      </div>
      {label}
    </label>
  );
}

function Field({ label, children, hint }: {
  label: string; children: React.ReactNode; hint?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium mb-1">{label}</label>
      {children}
      {hint && <p className="text-xs text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

// ─── Content form ─────────────────────────────────────────────────────────────

function ContentForm({ form, setForm, onSave, onCancel, loading, isEdit }: {
  form: typeof emptyForm;
  setForm: (f: typeof emptyForm) => void;
  onSave: () => void;
  onCancel: () => void;
  loading: boolean;
  isEdit: boolean;
}) {
  const subcat1Items = form.topic ? getSubcat1(form.topic) : [];
  const subcat2Items = form.topic && form.subcat1 ? getSubcat2(form.topic, form.subcat1) : [];
  const isPublicTopic = PUBLIC_TOPICS.includes(form.topic);
  // Members-only items can move between members-only topics after creation
  // (their bodies share one table); public items stay where they are.
  const lockClassification = isEdit && isPublicTopic;
  const topicOptions = isEdit ? TOPICS.filter(t => !PUBLIC_TOPICS.includes(t)) : TOPICS;

  function handleTitleChange(title: string) {
    // Keep the title block's text following the Title until it's edited separately.
    const tb = form.titleBlock;
    const follow = tb && (tb.text.trim() === '' || tb.text === form.title);
    setForm({
      ...form,
      title,
      slug: isEdit ? form.slug : slugify(title),
      titleBlock: follow ? { ...tb, text: title } : tb,
    });
  }

  /** Start a title block from the classic title, picture and layout. */
  function switchToTitleBlock() {
    const b = emptyTitleBlock();
    b.text = form.title;
    if (form.imageUrl && form.titleLayout !== 'title-only') {
      b.imageUrl = form.imageUrl;
      b.placement = form.titleLayout === 'image-right' ? 'right'
        : form.titleLayout === 'title-over' ? 'full'
        : 'left';
    }
    setForm({ ...form, titleBlock: b });
  }

  return (
    <div className="space-y-5">

      {/* ── Classification ── */}
      <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Classification</h2>
        <div className="grid grid-cols-3 gap-4">
          <Field label="Topic *">
            <select
              disabled={lockClassification}
              className="w-full border rounded px-3 py-2 text-sm disabled:bg-slate-50"
              value={form.topic}
              onChange={e => setForm({ ...form, topic: e.target.value, subcat1: '', subcat2: '' })}
            >
              {!isEdit && <option value="">— select —</option>}
              {(lockClassification ? [form.topic] : topicOptions).map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Subcat1">
            <select
              disabled={lockClassification || subcat1Items.length === 0}
              className="w-full border rounded px-3 py-2 text-sm disabled:bg-slate-50"
              value={form.subcat1}
              onChange={e => setForm({ ...form, subcat1: e.target.value, subcat2: '' })}
            >
              <option value="">— none —</option>
              {subcat1Items.map((i: TaxonomyItem) => (
                <option key={i.slug} value={i.slug}>{i.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Subcat2">
            <select
              disabled={lockClassification || subcat2Items.length === 0}
              className="w-full border rounded px-3 py-2 text-sm disabled:bg-slate-50"
              value={form.subcat2}
              onChange={e => setForm({ ...form, subcat2: e.target.value })}
            >
              <option value="">— none —</option>
              {subcat2Items.map((i: TaxonomyItem) => (
                <option key={i.slug} value={i.slug}>{i.label}</option>
              ))}
            </select>
          </Field>
        </div>
        {lockClassification && (
          <p className="text-xs text-slate-400">Topic and subcategories of public items cannot be changed after creation.</p>
        )}
        {isEdit && !lockClassification && (
          <p className="text-xs text-slate-400">
            Changing these moves the item to{' '}
            <span className="font-mono">{contentPath(form)}</span>. Old links redirect there.
          </p>
        )}
        {/* Show which body table will be used */}
        {form.topic && (
          <p className="text-xs text-slate-400">
            Body will be stored in{' '}
            <span className={`font-semibold ${isPublicTopic ? 'text-green-600' : 'text-amber-600'}`}>
              {isPublicTopic ? 'PublicContentBody (public)' : 'ProtectedContentBody (members only)'}
            </span>
          </p>
        )}
      </section>

      {/* ── Core meta fields ── */}
      <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Details</h2>

        <Field label="Title *">
          <input
            className="w-full border rounded px-3 py-2 text-sm"
            placeholder="e.g. Crude Markets June 2026"
            value={form.title}
            onChange={e => handleTitleChange(e.target.value)}
          />
        </Field>

        <Field label="Slug" hint={isEdit ? 'Slug cannot be changed after creation.' : 'Auto-generated from title — edit if needed.'}>
          <input
            className="w-full border rounded px-3 py-2 text-sm font-mono disabled:bg-slate-50"
            disabled={isEdit}
            value={form.slug}
            onChange={e => setForm({ ...form, slug: slugify(e.target.value) })}
          />
        </Field>

        <Field label="Intro" hint="First paragraph — visible to all visitors, including those not signed in.">
          <RichEditor
            value={form.intro}
            onChange={html => setForm({ ...form, intro: html })}
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Date *">
            <input
              type="date"
              className="w-full border rounded px-3 py-2 text-sm"
              value={form.date}
              onChange={e => setForm({ ...form, date: e.target.value })}
            />
          </Field>
        </div>

        <Field label="Image" hint="The card picture in listings (a wide 16:9 frame, as in the preview). Best size: about 1600 × 900 pixels (JPG, PNG, GIF or WebP, up to 10 MB); the whole image is shown, never cropped. With the classic title it is also shown at the top of the article. The title block below has its own image. Uploading the same picture again reuses the one already stored.">
          <ImageUploadField
            value={form.imageUrl}
            onChange={url => setForm({ ...form, imageUrl: url })}
            position={form.imagePosition}
            onPositionChange={pos => setForm({ ...form, imagePosition: pos })}
            showPosition={form.titleLayout === 'image-above' || form.titleLayout === 'image-below'}
          />
        </Field>


        <div className="flex gap-6">
          <Toggle label="Published" checked={form.isPublished} onChange={v => setForm({ ...form, isPublished: v })} />
        </div>
      </section>

      {/* ── Title block ── */}
      <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Title block</h2>
          {form.titleBlock && (
            <button
              type="button"
              onClick={() => setForm({ ...form, titleBlock: null })}
              className="text-xs text-slate-500 hover:underline"
            >
              Use the classic title instead
            </button>
          )}
        </div>
        {form.titleBlock ? (
          <>
            <p className="text-xs text-slate-500">
              A gray band right under the site header, the size of the conference banner.
              Any part left empty takes no space. The Title above is still used for cards,
              the browser tab and search; type a date into the title text if you want one shown.
            </p>
            <TitleBlockEditor
              value={form.titleBlock}
              onChange={titleBlock => setForm({ ...form, titleBlock })}
              pageTitle={form.title}
            />
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              This article uses the classic title (title, date and picture inside the article).
            </p>
            <button
              type="button"
              onClick={switchToTitleBlock}
              className="px-4 py-2 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
            >
              Switch to title block
            </button>
            {form.imageUrl && (
              <Field label="Title layout" hint="How the title and picture are arranged at the top of the article. The picture area is about 30% of the screen height. On phones, Image left and Image right show the picture above the title.">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {TITLE_LAYOUTS.map(l => (
                    <button
                      key={l.value}
                      type="button"
                      onClick={() => setForm({ ...form, titleLayout: l.value })}
                      className={`text-left px-3 py-2 rounded border text-sm ${form.titleLayout === l.value
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
                    >
                      <span className="font-medium block">{l.label}</span>
                      <span className={`text-xs ${form.titleLayout === l.value ? 'text-slate-200' : 'text-slate-400'}`}>{l.hint}</span>
                    </button>
                  ))}
                </div>
              </Field>
            )}
          </>
        )}
      </section>

      {/* ── Full body ── */}
      <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">
          Full Content{' '}
          <span className="normal-case font-normal text-slate-400 ml-1">
            {isPublicTopic ? '(publicly visible)' : '(members only)'}
          </span>
        </h2>
        <Field label="Body" hint={isPublicTopic ? 'Visible to all visitors.' : 'Only visible to registered members who are signed in.'}>
          <RichEditor
            value={form.body}
            onChange={html => setForm({ ...form, body: html })}
          />
        </Field>
      </section>

      {/* ── Video fields ── */}
      {form.topic === 'videos' && (
        <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Video</h2>
          <Field label="S3 Key" hint='e.g. "videos/modcon-cdu.mp4"'>
            <input
              className="w-full border rounded px-3 py-2 text-sm font-mono"
              placeholder="videos/filename.mp4"
              value={form.s3Key}
              onChange={e => setForm({ ...form, s3Key: e.target.value })}
            />
          </Field>
        </section>
      )}

      {/* ── Whitepaper / Resource fields ── */}
      {PDF_TOPICS.includes(form.topic) && (
        <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">PDF (optional)</h2>
          <PdfField
            value={form.fileKey}
            onChange={fileKey => setForm({ ...form, fileKey })}
            isPublicTopic={isPublicTopic}
          />
        </section>
      )}

      {/* ── Event fields ── */}
      {form.topic === 'events' && (
        <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">Event details</h2>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Event Date & Time">
              <input
                type="datetime-local"
                className="w-full border rounded px-3 py-2 text-sm"
                value={form.eventDate}
                onChange={e => setForm({ ...form, eventDate: e.target.value })}
              />
            </Field>
            <Field label="Location">
              <input
                className="w-full border rounded px-3 py-2 text-sm"
                placeholder="Houston, TX or Virtual"
                value={form.location}
                onChange={e => setForm({ ...form, location: e.target.value })}
              />
            </Field>
          </div>
        </section>
      )}

      {/* ── SEO ── */}
      <section className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-slate-400">SEO</h2>
        <Field label="SEO (JSON)">
          <textarea
            className="w-full border rounded px-3 py-2 text-sm font-mono"
            rows={3}
            placeholder='{"metaTitle": "...", "metaDescription": "...", "keywords": "..."}'
            value={form.seo}
            onChange={e => setForm({ ...form, seo: e.target.value })}
          />
        </Field>
      </section>

      {/* ── Actions ── */}
      <div className="flex gap-3">
        <button
          onClick={onSave}
          disabled={loading}
          className="px-5 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700 disabled:opacity-50"
        >
          {loading ? 'Saving…' : isEdit ? 'Update' : 'Create'}
        </button>
        <button
          onClick={onCancel}
          className="px-5 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function AdminContentPage() {
  const [view, setView]                     = useState<View>('list');
  const [items, setItems]                   = useState<MetaRecord[]>([]);
  const [topicFilter, setTopicFilter]       = useState<string>('all');
  const [form, setForm]                     = useState(emptyForm);
  const [editingMetaId, setEditingMetaId]   = useState<string | null>(null);
  const [editingBodyId, setEditingBodyId]   = useState<string | null>(null);
  const [deleteId, setDeleteId]             = useState<string | null>(null);
  const { message, showMessage }            = useMessage();
  const [isPending, startTransition]        = useTransition();

  useEffect(() => { loadItems(); }, []);

  async function loadItems() {
    // list() returns at most 100 records per call; follow nextToken for the rest.
    const all: MetaRecord[] = [];
    let nextToken: string | null | undefined;
    do {
      const result = await client.models.ContentMeta.list({ limit: 1000, nextToken });
      if (result.errors?.length) { showMessage(`❌ ${result.errors[0].message}`); break; }
      all.push(...result.data);
      nextToken = result.nextToken;
    } while (nextToken);
    setItems(all.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')));
  }

  const filteredItems = topicFilter === 'all'
    ? items
    : items.filter(i => i.topic === topicFilter);

  function parseSeo(raw: string): { value: string | undefined; error: boolean } {
    const trimmed = raw.trim();
    if (!trimmed) return { value: undefined, error: false };
    try {
      JSON.parse(trimmed);
      return { value: trimmed, error: false };
    } catch {
      return { value: undefined, error: true };
    }
  }

  // ── Create: write meta then correct body table ──
  async function handleCreate() {
    if (!form.topic || !form.title.trim() || !form.slug.trim() || !form.date) {
      showMessage('❌ Topic, Title, Slug and Date are required');
      return;
    }
    if (form.imageUrl && !isImageSrc(form.imageUrl)) {
      showMessage('❌ Image must be uploaded or a full https:// link');
      return;
    }
    const seo = parseSeo(form.seo);
    if (seo.error) { showMessage('❌ Invalid JSON in SEO'); return; }
    if (!confirmNotEmpty(form)) return;

    startTransition(async () => {
      try {
        // Detail pages look items up by slug alone, so slugs must be unique
        // across all topics (drafts included).
        const existing = await client.models.ContentMeta.listContentMetaBySlug({ slug: form.slug });
        if (existing.errors?.length) {
          showMessage(`❌ ${existing.errors[0].message}`);
          return;
        }
        if (existing.data.length > 0) {
          showMessage(`❌ The slug "${form.slug}" is already used by "${existing.data[0].title}". Choose another.`);
          return;
        }

        // 1️⃣ Create ContentMeta
        const metaResult = await client.models.ContentMeta.create({
          title:       form.title,
          slug:        form.slug,
          intro:       form.intro || undefined,
          topic:       form.topic,
          subcat1:     form.subcat1 || undefined,
          subcat2:     form.subcat2 || undefined,
          topicSubcat1: form.subcat1 ? topicSubcat1Key(form.topic, form.subcat1) : undefined,
          topicSubcat2: form.subcat1 && form.subcat2
            ? topicSubcat2Key(form.topic, form.subcat1, form.subcat2)
            : undefined,
          date:        form.date,
          isPublished: form.isPublished,
          imageUrl:    form.imageUrl || undefined,
          imagePosition: form.imagePosition,
          titleLayout: form.titleLayout,
          titleBlock:  serializeTitleBlock(form.titleBlock) ?? undefined,
          seo:         seo.value,
          location:    form.location || undefined,
          eventDate:   form.eventDate ? new Date(form.eventDate).toISOString() : undefined,
          hasPdf:      formHasPdf(form),
        });

        if (metaResult.errors?.length) {
          showMessage(`❌ ${metaResult.errors[0].message}`);
          return;
        }

        const metaId = metaResult.data?.id;
        if (!metaId) { showMessage('❌ Failed to get meta ID'); return; }

        // 2️⃣ Write to PublicContentBody or ProtectedContentBody based on topic.
        // If that fails, remove the ContentMeta again so a teaser with no
        // body is not left behind (it would be listed and hold the slug).
        const isPublic = PUBLIC_TOPICS.includes(form.topic);
        const fields = {
          metaId,
          body:    form.body || undefined,
          s3Key:   form.s3Key || undefined,
          fileKey: form.fileKey || undefined,
        };
        let bodyError: string | null = null;
        try {
          const bodyResult = isPublic
            ? await client.models.PublicContentBody.create({
                ...fields,
                contentType: form.topic === 'events' ? 'EVENTS' : 'RESOURCES',
              })
            : await client.models.ProtectedContentBody.create({
                ...fields,
                contentType: PROTECTED_CONTENT_TYPES[form.topic],
              });
          if (bodyResult.errors?.length) bodyError = bodyResult.errors[0].message;
        } catch (e) {
          bodyError = (e as Error).message;
        }

        if (bodyError) {
          const rollback = await client.models.ContentMeta.delete({ id: metaId }).catch(() => null);
          showMessage(
            rollback && !rollback.errors?.length
              ? `❌ Could not save the body, nothing was created: ${bodyError}`
              : `❌ Could not save the body (${bodyError}), and removing the half-created item also failed. Delete "${form.title}" from the list before retrying.`
          );
          loadItems();
          return;
        }

        showMessage('✅ Content created!');
        setForm(emptyForm);
        setView('list');
        loadItems();
      } catch (e) {
        showMessage('❌ ' + (e as Error).message);
      }
    });
  }

  // ── Update: meta + correct body table ──
  async function handleUpdate() {
    if (!editingMetaId || !form.title.trim() || !form.date) {
      showMessage('❌ Title and Date are required');
      return;
    }
    if (form.imageUrl && !isImageSrc(form.imageUrl)) {
      showMessage('❌ Image must be uploaded or a full https:// link');
      return;
    }
    const seo = parseSeo(form.seo);
    if (seo.error) { showMessage('❌ Invalid JSON in SEO'); return; }
    if (!confirmNotEmpty(form)) return;

    const isPublic = PUBLIC_TOPICS.includes(form.topic);

    startTransition(async () => {
      try {
        // 1️⃣ Update ContentMeta. Members-only items may have been moved to
        // another members-only topic or subcategory, so rewrite the
        // classification and its index keys together.
        const classification = isPublic ? {} : {
          topic:        form.topic,
          subcat1:      form.subcat1 || null,
          subcat2:      form.subcat2 || null,
          topicSubcat1: form.subcat1 ? topicSubcat1Key(form.topic, form.subcat1) : null,
          topicSubcat2: form.subcat1 && form.subcat2
            ? topicSubcat2Key(form.topic, form.subcat1, form.subcat2)
            : null,
        };
        const metaResult = await client.models.ContentMeta.update({
          id:          editingMetaId,
          ...classification,
          title:       form.title,
          // null (not undefined) so emptying a field actually clears it
          intro:       form.intro || null,
          date:        form.date,
          isPublished: form.isPublished,
          imageUrl:    form.imageUrl || null,
          imagePosition: form.imagePosition,
          titleLayout: form.titleLayout,
          // null switches the article back to the classic title
          titleBlock:  serializeTitleBlock(form.titleBlock),
          seo:         seo.value ?? null,
          location:    form.location || null,
          eventDate:   form.eventDate ? new Date(form.eventDate).toISOString() : null,
          hasPdf:      formHasPdf(form),
        });

        if (metaResult.errors?.length) {
          showMessage(`❌ ${metaResult.errors[0].message}`);
          return;
        }

        // 2️⃣ Update the correct body table, or create the body if it is missing
        const fields = {
          body:    form.body || null,
          s3Key:   form.s3Key || null,
          fileKey: form.fileKey || null,
        };
        const bodyResult = isPublic
          ? editingBodyId
            ? await client.models.PublicContentBody.update({ id: editingBodyId, ...fields })
            : await client.models.PublicContentBody.create({
                metaId:      editingMetaId,
                contentType: form.topic === 'events' ? 'EVENTS' : 'RESOURCES',
                ...fields,
              })
          : editingBodyId
            ? await client.models.ProtectedContentBody.update({
                id:          editingBodyId,
                contentType: PROTECTED_CONTENT_TYPES[form.topic],
                ...fields,
              })
            : await client.models.ProtectedContentBody.create({
                metaId:      editingMetaId,
                contentType: PROTECTED_CONTENT_TYPES[form.topic],
                ...fields,
              });
        if (bodyResult.errors?.length) {
          showMessage(`❌ ${bodyResult.errors[0].message}`);
          return;
        }

        showMessage('✅ Content updated!');
        setEditingMetaId(null);
        setEditingBodyId(null);
        setForm(emptyForm);
        setView('list');
        loadItems();
      } catch (e) {
        showMessage('❌ ' + (e as Error).message);
      }
    });
  }

  // ── Delete: remove meta first, then body ──
  // Meta first so a partial failure never leaves a listed teaser with no
  // body; a leftover body is invisible and is reported below.
  async function handleDelete() {
    if (!deleteId) return;
    startTransition(async () => {
      try {
        // Find the meta to know which body table to clean up
        const deletingItem = items.find(i => i.id === deleteId);
        const isPublic = deletingItem ? PUBLIC_TOPICS.includes(deletingItem.topic) : false;

        const bodyRecords = await listBodies(isPublic, deleteId);

        const metaResult = await client.models.ContentMeta.delete({ id: deleteId });
        if (metaResult.errors?.length) { showMessage(`❌ ${metaResult.errors[0].message}`); return; }

        let bodyFailed = false;
        for (const body of bodyRecords) {
          const result = await (isPublic
            ? client.models.PublicContentBody.delete({ id: body.id })
            : client.models.ProtectedContentBody.delete({ id: body.id })
          ).catch(() => null);
          if (!result || result.errors?.length) bodyFailed = true;
        }

        setDeleteId(null);
        loadItems();
        if (bodyFailed) {
          showMessage(`⚠️ Deleted from the site, but its body record could not be removed (metaId ${deleteId}).`);
          return;
        }
        showMessage('✅ Deleted!');
      } catch (e) {
        showMessage('❌ ' + (e as Error).message);
      }
    });
  }

  // ── Start edit: load meta + fetch from correct body table ──
  async function startEdit(item: MetaRecord) {
    const isPublic = PUBLIC_TOPICS.includes(item.topic);
    let body;
    try {
      body = (await listBodies(isPublic, item.id))[0] ?? null;
    } catch (e) {
      showMessage('❌ ' + (e as Error).message);
      return;
    }

    setForm({
      title:       item.title,
      slug:        item.slug,
      intro:       item.intro ?? '',
      topic:       item.topic,
      subcat1:     item.subcat1 ?? '',
      subcat2:     item.subcat2 ?? '',
      date:        item.date,
      isPublished: item.isPublished ?? true,
      imageUrl:    item.imageUrl ?? '',
      imagePosition: toImagePosition(item.imagePosition),
      titleLayout: toTitleLayout(item.titleLayout),
      titleBlock:  parseTitleBlock(item.titleBlock),
      seo:         normalizeSeo(item.seo),
      location:    item.location ?? '',
      eventDate:   item.eventDate ? toLocalDateTimeInput(item.eventDate) : '',
      body:    body?.body ?? '',
      s3Key:   body?.s3Key ?? '',
      fileKey: body?.fileKey ?? '',
    });

    setEditingMetaId(item.id);
    setEditingBodyId(body?.id ?? null);
    setView('edit');
  }

  // ─── List view ──────────────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-slate-800">Content Manager</h1>
          <button
            onClick={() => { setForm(emptyForm); setView('create'); }}
            className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-semibold hover:bg-amber-700"
          >
            + New Content
          </button>
        </div>

        {message && (
          <div className="px-4 py-2 rounded-lg bg-slate-100 text-sm text-center">{message}</div>
        )}

        {/* Topic filter */}
        <div className="flex gap-2 flex-wrap">
          {['all', ...TOPICS].map(t => (
            <button
              key={t}
              onClick={() => setTopicFilter(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 ${
                topicFilter === t
                  ? 'bg-amber-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t === 'all' ? 'All' : t}
              <span className="ml-1.5 text-[10px] opacity-70">
                ({t === 'all' ? items.length : items.filter(i => i.topic === t).length})
              </span>
            </button>
          ))}
        </div>

        <div className="border rounded-xl overflow-hidden shadow-sm bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Title</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Topic</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Subcat1</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Date</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Published</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Access</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map(item => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-800 max-w-xs truncate">{item.title}</td>
                  <td className="px-4 py-3 text-slate-500">{item.topic}</td>
                  <td className="px-4 py-3 text-slate-500">{item.subcat1 ?? '—'}</td>
                  <td className="px-4 py-3 text-slate-500">{item.date}</td>
                  <td className="px-4 py-3">{item.isPublished ? '✅' : '⬜'}</td>
                  <td className="px-4 py-3">
                    {PUBLIC_TOPICS.includes(item.topic)
                      ? <span className="text-xs text-green-600 font-medium">Public</span>
                      : <span className="text-xs text-amber-600 font-medium">Members</span>
                    }
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        onClick={() => startEdit(item)}
                        className="px-3 py-1 bg-blue-50 text-blue-700 rounded text-xs font-medium hover:bg-blue-100"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => setDeleteId(item.id)}
                        className="px-3 py-1 bg-red-50 text-red-700 rounded text-xs font-medium hover:bg-red-100"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredItems.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    No content found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Delete confirm modal */}
        {deleteId && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl p-6 shadow-xl space-y-4 w-80">
              <p className="font-semibold text-slate-800">Delete this content?</p>
              <p className="text-sm text-slate-500">This cannot be undone.</p>
              <div className="flex gap-3">
                <button
                  onClick={handleDelete}
                  disabled={isPending}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
                >
                  {isPending ? 'Deleting…' : 'Delete'}
                </button>
                <button
                  onClick={() => setDeleteId(null)}
                  className="px-4 py-2 bg-gray-200 rounded-lg text-sm font-semibold hover:bg-gray-300"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ─── Create / Edit view ─────────────────────────────────────────────────────
  return (
    <div className="p-6 space-y-5 max-w-3xl">
      <div className="flex items-center gap-3">
        <button
          onClick={() => { setView('list'); setEditingMetaId(null); setEditingBodyId(null); setForm(emptyForm); }}
          className="text-sm text-slate-500 hover:text-slate-800"
        >
          ← Back
        </button>
        <h1 className="text-xl font-bold text-slate-800">
          {view === 'create' ? 'Create Content' : 'Edit Content'}
        </h1>
      </div>

      {message && (
        <div className="px-4 py-2 rounded-lg bg-slate-100 text-sm">{message}</div>
      )}

      <ContentForm
        form={form}
        setForm={setForm}
        onSave={view === 'create' ? handleCreate : handleUpdate}
        onCancel={() => { setView('list'); setEditingMetaId(null); setEditingBodyId(null); setForm(emptyForm); }}
        loading={isPending}
        isEdit={view === 'edit'}
      />
    </div>
  );
}