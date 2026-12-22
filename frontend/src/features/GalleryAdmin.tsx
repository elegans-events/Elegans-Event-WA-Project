"use client";
import { useState } from "react";
import { Eye, EyeOff, Plus, Star, Trash2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import type { GalleryRecord } from "@/lib/types";
import { Badge, Card, CardHeader, Empty, Field, PageHeader, Select, State, enumOpts, useToast } from "@/components/DashboardUi";
import { GALLERY_CATEGORIES, label } from "@/lib/utils";

export default function GalleryAdmin() {
  const toast = useToast();
  const [category, setCategory] = useState("all");
  const { data, loading, error, reload } = useApi<{ items: GalleryRecord[] }>("/gallery", { category });
  const rows = items(data);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ title: "", locationLabel: "", category: "weddings", subTag: "", isFeatured: false, isPublished: true, displayOrder: "0" });

  async function createItem() {
    if (!file) return toast.show("Select an image file first (JPEG, PNG, or WebP).", "err");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      return toast.show("Choose a JPEG, PNG, or WebP file up to 8 MB.", "err");
    }
    if (f.title.trim().length < 2 || f.locationLabel.trim().length < 2) {
      return toast.show("Title and location label are required.", "err");
    }
    setBusy(true);
    try {
      const up = await api<{ uploadUrl: string; storagePath: string }>("/gallery/upload-url", {
        method: "POST",
        body: { category: f.category, contentType: file.type, fileSizeBytes: file.size },
      });
      const putRes = await fetch(up.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putRes.ok) throw new Error("Failed to upload image to Supabase Storage.");
      await api("/gallery", {
        method: "POST",
        body: {
          title: f.title.trim(),
          locationLabel: f.locationLabel.trim(),
          category: f.category,
          ...(f.subTag.trim() ? { subTag: f.subTag.trim() } : {}),
          storagePath: up.storagePath,
          isFeatured: f.isFeatured,
          isPublished: f.isPublished,
          displayOrder: Number(f.displayOrder || 0),
        },
      });
      setOpen(false);
      setFile(null);
      setF({ title: "", locationLabel: "", category: "weddings", subTag: "", isFeatured: false, isPublished: true, displayOrder: "0" });
      toast.show("Portfolio item added");
      reload();
    } catch (e: unknown) { toast.show(errMsg(e), "err"); } finally { setBusy(false); }
  }

  async function toggle(item: GalleryRecord, patch: { isPublished?: boolean; isFeatured?: boolean }) {
    try { await api(`/gallery/${item.id}`, { method: "PATCH", body: patch }); toast.show("Gallery updated"); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); }
  }

  async function remove(item: GalleryRecord) {
    if (!confirm(`Delete "${item.title}" from the portfolio and Storage?`)) return;
    try { await api(`/gallery/${item.id}`, { method: "DELETE" }); toast.show("Deleted"); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); }
  }

  return (<>
    <PageHeader title="Portfolio Gallery" badge={<Badge text={`${rows.length} items`} />} sub="Curated photographs stored in Supabase Storage and shown on the public marketing site."
      actions={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={15} />Add Portfolio Photo</button>} />
    <Card className="mb-6 flex flex-wrap items-center gap-3 p-4">
      <div className="w-60"><Select value={category} onChange={setCategory} options={[{ v: "all", l: "All categories" }, ...enumOpts(GALLERY_CATEGORIES)]} /></div>
    </Card>
    <State loading={loading && !data} error={error} reload={reload}>
      {rows.length === 0 ? <Card><Empty title="No gallery items yet" sub="Upload portfolio photographs to publish them on the website." /></Card> :
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <div className="relative h-48 bg-sand">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.publicUrl} alt={item.title} className="h-full w-full object-cover" />
                <div className="absolute left-3 top-3 flex gap-1.5">
                  <Badge text={label(item.category)} />
                  {item.isFeatured && <Badge v="confirmed" text="Featured" />}
                  {!item.isPublished && <Badge v="pending" text="Hidden" />}
                </div>
              </div>
              <div className="p-4">
                <p className="font-semibold">{item.title}</p>
                <p className="text-xs text-neutral-500">{item.locationLabel}{item.subTag ? ` · ${item.subTag}` : ""} · Order {item.displayOrder}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="btn-ghost !py-1 !text-xs" onClick={() => toggle(item, { isPublished: !item.isPublished })}>{item.isPublished ? <><EyeOff size={12} />Hide</> : <><Eye size={12} />Publish</>}</button>
                  <button className="btn-ghost !py-1 !text-xs" onClick={() => toggle(item, { isFeatured: !item.isFeatured })}><Star size={12} />{item.isFeatured ? "Unfeature" : "Feature"}</button>
                  <button className="btn-danger ml-auto !py-1 !text-xs" onClick={() => remove(item)}><Trash2 size={12} /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>}
    </State>
    {open && <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><Card className="w-full max-w-lg"><CardHeader title="Upload portfolio photo" right={<button className="text-xs text-neutral-500" onClick={() => setOpen(false)}>Close</button>} />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Image file (JPEG, PNG, WebP up to 8 MB)"><input type="file" accept="image/jpeg,image/png,image/webp" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Title"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Midsummer Garden Ceremony" /></Field></div>
        <Field label="Location label"><input className="input" value={f.locationLabel} onChange={(e) => setF({ ...f, locationLabel: e.target.value })} placeholder="e.g. Lake Como" /></Field>
        <Field label="Category"><Select value={f.category} onChange={(v) => setF({ ...f, category: v })} options={enumOpts(GALLERY_CATEGORIES)} /></Field>
        <Field label="Sub-tag (optional)"><input className="input" value={f.subTag} onChange={(e) => setF({ ...f, subTag: e.target.value })} placeholder="e.g. home-grid or gala-hero" /></Field>
        <Field label="Display order"><input type="number" className="input" value={f.displayOrder} onChange={(e) => setF({ ...f, displayOrder: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isFeatured} onChange={(e) => setF({ ...f, isFeatured: e.target.checked })} /> Featured showcase</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isPublished} onChange={(e) => setF({ ...f, isPublished: e.target.checked })} /> Published</label>
      </div>
      <div className="flex justify-end gap-2 border-t border-line p-4"><button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={createItem}>{busy ? "Uploading…" : "Upload & Save"}</button></div></Card></div>}
    {toast.node}
  </>);
}
