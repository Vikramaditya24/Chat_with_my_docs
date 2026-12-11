import { forwardDocumentRequest, uploadDocument } from "../../document-proxy";

export function GET(request: Request) {
  return forwardDocumentRequest(request);
}

export function POST(request: Request) {
  return uploadDocument(request);
}
