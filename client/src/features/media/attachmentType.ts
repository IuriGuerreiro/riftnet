import type { Attachment } from "@/gen/v1/messages_pb";

export function attachmentType({
  contentType,
  filename,
}: Pick<Attachment, "contentType" | "filename">) {
  if (
    /^image\/(?!svg)[a-z0-9]/i.test(contentType) &&
    /\.(avif|apng|bmp|gif|heic|heif|ico|jpe?g|jfif|jxl|png|tiff?|webp)$/i.test(filename)
  )
    return "image";
  if (
    /^video\/[a-z0-9]/i.test(contentType) &&
    /\.(3g[2p]|avi|flv|m4v|mkv|mov|mp4|mpe?g|ogv|webm|wmv)$/i.test(filename)
  )
    return "video";
  return "file";
}
