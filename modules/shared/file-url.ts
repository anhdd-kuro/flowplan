// A file of Flowplan as a viewer or block names it: /api/files/<id>, or a
// file of a shared page (/api/share/<token>/files/<id>). The PDF viewer
// (modules/pdf/ui/pdf-viewer.tsx) and the file viewers (modules/viewers/ui/)
// open only these.
export const fileLink = /^\/api\/(files\/[\w-]+|share\/[\w-]+\/files\/[\w-]+)$/;
