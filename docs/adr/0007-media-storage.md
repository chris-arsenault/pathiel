# 0007 — Keep images and larger files in object storage

- Status: Accepted
- Date: 2026-12-15

## Context

Lessons need photographs, rendered plots, screenshots, papers, recordings and data files. The library keeps documents and their revisions in PostgreSQL, and a document reaches readers and assistants as text. Authors work through MCP and the web workspace. The API is a Lambda behind a load balancer, which suits small JSON requests.

## Decision

Keep images and other larger files in an S3 bucket and link them from documents by address. An author asks [`create_upload`](../../backend/src/uploads.rs) for a presigned address, sends the bytes straight to the bucket, and links the public address the operation returns. Readers fetch files through CloudFront on a [hostname of its own](../../infrastructure/terraform/media.tf). A stored file is public and never changes: a correction is a new file at a new address.

Pathiel signs the address and keeps no record of the file. The document revision that links a file is the record of its use.

## Alternatives considered

- **Files in PostgreSQL** keep one store and one history, but every backup and every read of a revision then carries the bytes.
- **Uploads through the API** let the server inspect each file, but pass every byte through Lambda and the load balancer's request limit.
- **Images by outside address only** needs nothing built, but a lesson then depends on hosts that move or remove files.
- **The application's hostname** saves a distribution, but serves author-supplied files from the origin that holds a signed-in session.
- **A table of uploads** would support listing, deletion and finding unlinked files. It adds a schema and a completion step that no reader or author needs today.
- **The AWS SDK** would sign the address with a maintained library, at the cost of a large dependency for one signature. The [signer](../../backend/src/uploads.rs) is checked against the example in the S3 API reference and against botocore.

## Consequences

Documents stay text, and any Markdown reader can show their files. A file is readable by anyone who has its address, so private material stays out of uploads. The signature fixes the content type and the exact length, so S3 refuses a file that differs from what the author declared. Files are stored under the extension of their declared type, and an SVG opened on its own is served sandboxed. Earlier revisions keep their images because addresses never change. Nothing removes a file when lessons stop linking it, so removal happens in the bucket. A local server has no bucket and answers `create_upload` with `uploads_unavailable`.
