import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

const MIME_TO_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

const ALLOWED_EXTS = new Set(["mp4", "webm", "mov"]);

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.SETTINGS_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: Only authorized managers can upload site media." },
      { status: 403 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!file || typeof file === "string") {
    return NextResponse.json({ error: "No video file provided." }, { status: 400 });
  }

  if (file.size <= 0) {
    return NextResponse.json({ error: "Uploaded video file is empty." }, { status: 400 });
  }
  if (file.size > MAX_VIDEO_BYTES) {
    return NextResponse.json(
      { error: "Video file exceeds the 50 MB maximum limit." },
      { status: 400 }
    );
  }

  const rawExt = path.extname(file.name || "").replace(".", "").toLowerCase();
  const ext = MIME_TO_EXT[file.type] || (ALLOWED_EXTS.has(rawExt) ? rawExt : "");
  if (!ext) {
    return NextResponse.json(
      { error: "Unsupported video format. Please upload an MP4, WebM, or MOV video." },
      { status: 400 }
    );
  }

  const safeSlug =
    path
      .basename(file.name || "pool-video", path.extname(file.name || ""))
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "pool-video";
  const filename = `${safeSlug}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.${ext}`;

  const buffer = Buffer.from(await file.arrayBuffer());

  // Optional Vercel Blob REST upload when BLOB_READ_WRITE_TOKEN is configured
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (blobToken) {
    const blobRes = await fetch(
      `https://blob.vercel-storage.com/videos/${encodeURIComponent(filename)}`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${blobToken}`,
          "content-type": file.type || "video/mp4",
          "x-api-version": "7",
        },
        body: buffer,
      }
    );

    if (!blobRes.ok) {
      const errText = await blobRes.text().catch(() => "");
      return NextResponse.json(
        { error: `Cloud storage upload failed (${blobRes.status}). ${errText}`.trim() },
        { status: 502 }
      );
    }

    const blobJson = (await blobRes.json().catch(() => ({}))) as { url?: string };
    if (!blobJson?.url) {
      return NextResponse.json(
        { error: "Cloud storage upload did not return a public video URL." },
        { status: 502 }
      );
    }
    return NextResponse.json({ success: true, url: blobJson.url });
  }

  // Fallback: writable local disk directory served with byte-range streaming
  const uploadDir = path.join(process.cwd(), "uploads", "videos");
  try {
    await fs.mkdir(uploadDir, { recursive: true });
    await fs.writeFile(path.join(uploadDir, filename), buffer);
    return NextResponse.json({
      success: true,
      url: `/api/media/videos/${filename}`,
    });
  } catch (err: any) {
    const code = err?.code || "";
    if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
      return NextResponse.json(
        {
          error:
            "This server has a read-only filesystem. Configure BLOB_READ_WRITE_TOKEN or paste an external MP4/YouTube URL.",
        },
        { status: 501 }
      );
    }
    console.error("Video upload failed:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to save uploaded video." },
      { status: 500 }
    );
  }
}
