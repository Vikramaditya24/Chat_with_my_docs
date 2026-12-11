import { forwardDocumentRequest, uploadDocument } from "../../../document-proxy";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  return uploadDocument(request, (await params).id);
}

export async function DELETE(request: Request, { params }: Context) {
  return forwardDocumentRequest(request, (await params).id);
}
