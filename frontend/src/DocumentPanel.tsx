import { useEffect, useRef, useState } from "react";
import type { DocumentSummary } from "./api";
import type { RejectedFile } from "./files";

interface Props {
  documents: DocumentSummary[];
  selected: ReadonlySet<string>;
  rejected: RejectedFile[];
  uploading: string[];
  error: string;
  onFiles: (files: File[]) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

export function DocumentPanel(props: Props) {
  const { documents, selected, rejected, uploading, error, onFiles, onToggle, onDelete } = props;
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState<DocumentSummary | null>(null);
  const busy = uploading.length > 0;

  return (
    <section className="panel" aria-labelledby="documents-heading">
      <h2 id="documents-heading">Documents</h2>
      <label
        className={`dropzone${dragging ? " dragging" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!busy) onFiles([...event.dataTransfer.files]);
        }}
      >
        <input
          type="file"
          multiple
          accept=".pdf,.txt,.csv"
          disabled={busy}
          onChange={(event) => {
            onFiles([...(event.target.files ?? [])]);
            event.target.value = ""; // lets the same file be picked again
          }}
        />
        <strong>Choose files or drop them here</strong>
        <span>PDF, TXT or CSV. Up to 5 files, 5 MB each.</span>
      </label>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {documents.length + uploading.length + rejected.length === 0 && !error && (
        <p className="hint">No documents yet.</p>
      )}
      <ul className="documents" aria-live="polite">
        {uploading.map((name, i) => (
          <li key={`uploading-${i}`}>
            <span className="name">{name}</span>
            <span className="status">Uploading…</span>
          </li>
        ))}
        {rejected.map((file, i) => (
          <li key={`rejected-${i}`}>
            <span className="name">{file.name}</span>
            <span className="status failed">Not uploaded</span>
            <span className="reason">{file.error}</span>
          </li>
        ))}
        {documents.map((doc) => (
          <li key={doc.id}>
            <label className="name">
              <input
                type="checkbox"
                checked={selected.has(doc.id)}
                disabled={doc.status !== "ready"}
                onChange={() => onToggle(doc.id)}
              />
              {doc.original_name}
            </label>
            <span className={`status ${doc.status}`}>
              {doc.status === "ready" ? "Ready" : "Failed"}
            </span>
            <button
              type="button"
              className="link"
              aria-label={`Delete ${doc.original_name}`}
              onClick={() => setDeleting(doc)}
            >
              Delete
            </button>
            {doc.error && <span className="reason">{doc.error}</span>}
          </li>
        ))}
      </ul>
      {deleting && (
        <DeleteDialog
          document={deleting}
          onConfirm={() => onDelete(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

interface DeleteDialogProps {
  document: DocumentSummary;
  onConfirm: () => void;
  onClose: () => void;
}

function DeleteDialog({ document, onConfirm, onClose }: DeleteDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="delete-heading" onClose={onClose}>
      <h2 id="delete-heading">Delete {document.original_name}?</h2>
      <p>
        Uploaded {new Date(document.created_at).toLocaleString()}. The file and its text are
        removed for good. Results that already used it are kept.
      </p>
      <div className="dialog-actions">
        <button type="button" autoFocus onClick={() => dialog.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          className="danger"
          onClick={() => {
            onConfirm();
            dialog.current?.close();
          }}
        >
          Delete
        </button>
      </div>
    </dialog>
  );
}
