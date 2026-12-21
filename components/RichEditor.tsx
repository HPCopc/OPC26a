'use client';

import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Image from '@tiptap/extension-image';
import { useEffect, useRef, useState } from 'react';
import { uploadSiteImage } from '@/lib/siteImages';
import PdfPicker from '@/components/admin/PdfPicker';
import type { SitePdf } from '@/lib/sitePdfs';

interface RichEditorProps {
  value: string;           // HTML string
  onChange: (html: string) => void;
}

export default function RichEditor({ value, onChange }: RichEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      // No target/rel here: sanitizeHtml decides new-tab per link at render.
      Link.configure({ openOnClick: false, HTMLAttributes: { target: null, rel: null } }),
      Placeholder.configure({ placeholder: 'Write page content here...' }),
      Image.configure({ inline: false }),
    ],
    content: value,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  // Sync external value changes (e.g. when loading a page to edit)
  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value);
    }
  }, [value]);

  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function insertImage(file: File) {
    if (!editor) return;
    setUploading(true);
    try {
      const { url: src, reused } = await uploadSiteImage(file);
      if (reused) window.alert('This picture was already uploaded, so the existing one is used.');
      const alt = window.prompt(
        'Describe the image for people who cannot see it (optional):',
        ''
      ) ?? '';
      editor.chain().focus().setImage({ src, alt: alt.trim() || undefined }).run();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'The image could not be uploaded.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  const [pickingPdf, setPickingPdf] = useState(false);

  /** Link the selected text to the PDF, or insert a link named after it. */
  function insertPdf(pdf: SitePdf) {
    setPickingPdf(false);
    if (!editor) return;
    if (!editor.state.selection.empty) {
      editor.chain().focus().setLink({ href: pdf.url }).run();
      return;
    }
    const name = pdf.name.replace(/\.pdf$/i, '').replace(/-/g, ' ');
    editor.chain().focus().insertContent([
      { type: 'text', text: `📄 ${name} (PDF)`, marks: [{ type: 'link', attrs: { href: pdf.url } }] },
      { type: 'text', text: ' ' },
    ]).run();
  }

  if (!editor) return null;

  return (
    <div className="border rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap gap-1 p-2 bg-gray-50 border-b">
        <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()}
          active={editor.isActive('bold')} title="Bold">
          <b>B</b>
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()}
          active={editor.isActive('italic')} title="Italic">
          <i>I</i>
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()}
          active={editor.isActive('strike')} title="Strikethrough">
          <s>S</s>
        </ToolbarButton>

        <div className="w-px bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          active={editor.isActive('heading', { level: 1 })} title="H1">
          H1
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          active={editor.isActive('heading', { level: 2 })} title="H2">
          H2
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          active={editor.isActive('heading', { level: 3 })} title="H3">
          H3
        </ToolbarButton>

        <div className="w-px bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()}
          active={editor.isActive('bulletList')} title="Bullet List">
          • List
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()}
          active={editor.isActive('orderedList')} title="Numbered List">
          1. List
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleBlockquote().run()}
          active={editor.isActive('blockquote')} title="Blockquote">
          ❝
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          active={editor.isActive('codeBlock')} title="Code Block">
          {'</>'}
        </ToolbarButton>

        <div className="w-px bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => {
          const url = window.prompt(
            'Enter a page on this site (e.g. /contact) or a full URL (https://…):',
            editor.getAttributes('link').href ?? ''
          );
          if (url) editor.chain().focus().setLink({ href: url }).run();
        }} active={editor.isActive('link')} title="Link">
          🔗
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().unsetLink().run()}
          active={false} title="Remove Link">
          🔗✕
        </ToolbarButton>

        <div className="w-px bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => { if (!uploading) fileInput.current?.click(); }}
          active={false} title="Upload an image">
          {uploading ? 'Uploading…' : '🖼 Image'}
        </ToolbarButton>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) insertImage(f); }}
        />
        <ToolbarButton onClick={() => setPickingPdf(true)} active={false} title="Add a link to a PDF">
          📄 PDF
        </ToolbarButton>

        <div className="w-px bg-gray-300 mx-1" />

        <ToolbarButton onClick={() => editor.chain().focus().undo().run()}
          active={false} title="Undo">
          ↩
        </ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().redo().run()}
          active={false} title="Redo">
          ↪
        </ToolbarButton>
      </div>

      {pickingPdf && <PdfPicker onPick={insertPdf} onClose={() => setPickingPdf(false)} />}

      {/* Editor Area */}
      <EditorContent
        editor={editor}
        className="prose prose-sm max-w-none p-4 min-h-[200px] focus-within:outline-none [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:text-blue-700 [&_a]:underline"
      />
    </div>
  );
}

function ToolbarButton({ onClick, active, title, children }: {
  onClick: () => void;
  active: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`px-2 py-1 text-sm rounded font-medium transition-colors
        ${active
          ? 'bg-gray-800 text-white'
          : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
        }`}
    >
      {children}
    </button>
  );
}