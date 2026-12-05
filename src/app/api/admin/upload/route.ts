import { NextResponse } from "next/server";
import { getStaffActor } from "@/lib/admin-auth";
import { storeEditorialImage } from "@/lib/media-storage";
import { prisma } from "@/lib/prisma";

const VALID_FOLDERS = new Set(["editorial", "pitches", "covers", "avatars"]);

export async function POST(request: Request) {
  const actor = await getStaffActor();
  if (!actor) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 403 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "missing_file" }, { status: 400 });
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    return NextResponse.json({ ok: false, error: "missing_file" }, { status: 400 });
  }

  const rawFolder = String(formData.get("folder") ?? "editorial");
  const folder = VALID_FOLDERS.has(rawFolder)
    ? (rawFolder as "editorial" | "pitches" | "covers" | "avatars")
    : "editorial";

  const widthRaw = Number.parseInt(String(formData.get("width") ?? ""), 10);
  const heightRaw = Number.parseInt(String(formData.get("height") ?? ""), 10);
  const altEn = String(formData.get("altEn") ?? "").trim().slice(0, 220) || null;
  const altAr = String(formData.get("altAr") ?? "").trim().slice(0, 220) || null;

  const stored = await storeEditorialImage({ file: fileEntry, folder });
  if (!stored.ok) {
    return NextResponse.json({ ok: false, error: stored.code }, { status: 400 });
  }

  const record = await prisma.media.upsert({
    where: { key: stored.media.key },
    update: {
      url: stored.media.url,
      mimeType: stored.media.mimeType,
      sizeBytes: stored.media.sizeBytes,
      data: stored.media.inlineBytes
        ? new Uint8Array(stored.media.inlineBytes)
        : null,
      width: Number.isFinite(widthRaw) && widthRaw > 0 ? widthRaw : null,
      height: Number.isFinite(heightRaw) && heightRaw > 0 ? heightRaw : null,
      altEn,
      altAr,
    },
    create: {
      key: stored.media.key,
      url: stored.media.url,
      mimeType: stored.media.mimeType,
      sizeBytes: stored.media.sizeBytes,
      data: stored.media.inlineBytes
        ? new Uint8Array(stored.media.inlineBytes)
        : null,
      width: Number.isFinite(widthRaw) && widthRaw > 0 ? widthRaw : null,
      height: Number.isFinite(heightRaw) && heightRaw > 0 ? heightRaw : null,
      altEn,
      altAr,
      uploadedById: actor.id,
    },
    select: {
      id: true,
      url: true,
      width: true,
      height: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  return NextResponse.json({ ok: true, media: record });
}
