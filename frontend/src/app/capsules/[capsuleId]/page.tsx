'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { CapsuleDialog } from '@/components/capsule-dialog';
import { CapsuleNameForm } from '@/components/capsule-name-form';
import { ProtectedPage } from '@/components/protected-page';
import { ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import {
  capsuleErrorMessage, openingLabel, roleLabels, statusLabels, type CapsuleDetail, type CapsuleResponse,
} from '@/lib/capsules';
import { useCapsuleRequest } from '@/lib/use-capsule-request';

export default function CapsulePage() {
  const { capsuleId } = useParams<{ capsuleId: string }>();
  return <ProtectedPage>{user => <Capsule key={user.id + '/' + capsuleId} id={capsuleId} />}</ProtectedPage>;
}

function Capsule({ id }: { id: string }) {
  const router = useRouter();
  const { apiFetch } = useAuth();
  const path = '/capsules/' + encodeURIComponent(id);
  const { result, retry } = useCapsuleRequest<CapsuleResponse>(path);
  const [updated, setUpdated] = useState<CapsuleDetail>();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const capsule = updated ?? result?.data?.capsule;

  async function rename(title: string) {
    setBusy(true);
    try {
      const response = await apiFetch<CapsuleResponse>(path, { method: 'PATCH', body: JSON.stringify({ title }) });
      setUpdated(response.capsule);
      setEditing(false);
    } finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    setDeleteError('');
    try {
      await apiFetch<void>(path, { method: 'DELETE' });
      router.replace('/workspace');
    } catch (error) {
      setDeleteError(capsuleErrorMessage(error));
      setBusy(false);
    }
  }

  function closeDelete() {
    if (busy) return;
    setConfirming(false);
    setDeleteError('');
  }

  const error = result?.error;
  const unavailable = error instanceof ApiError && (error.status === 404 || error.status === 400);

  return (
    <main className="page capsule-page">
      <Link href="/workspace" className="back-link">← Kembali ke ruang kerja</Link>
      {!result && <p className="loading" role="status">Memuat kapsul…</p>}
      {result && 'error' in result && (
        <section className="empty">
          {unavailable ? <h1>Kapsul tidak ditemukan atau Anda tidak memiliki akses</h1> : <>
            <p className="error" role="alert">{capsuleErrorMessage(error)}</p>
            <button className="outline" onClick={retry}>Coba lagi</button>
          </>}
        </section>
      )}
      {capsule && <>
        <header className="capsule-detail-heading">
          <div className="capsule-meta">
            <span className="capsule-badge" data-status={capsule.status}>{statusLabels[capsule.status]}</span>
            <span>{roleLabels[capsule.role]}</span>
          </div>
          <div className="capsule-heading">
            <h1>{capsule.title}</h1>
            {capsule.capabilities.canRename && !editing &&
              <button className="outline" disabled={busy} onClick={() => setEditing(true)}>Ubah nama</button>}
          </div>
          {editing && <CapsuleNameForm initialTitle={capsule.title} submitLabel="Simpan nama" busy={busy}
            onCancel={() => setEditing(false)} onSave={rename} />}
        </header>
        <div className="capsule-sections">
          <section className="capsule-story">
            <h2>Cerita kapsul</h2>
            <p>Cerita kapsul masih kosong. Editor blok cerita akan hadir di fase berikutnya.</p>
          </section>
          <section>
            <h2>Pengaturan penyegelan &amp; pembukaan</h2>
            <p>{openingLabel(capsule.openingSummary)}. Pengaturan waktu dan cara pembukaan akan tersedia di fase mendatang.</p>
          </section>
          <section>
            <h2>Kolaborator &amp; penerima</h2>
            <p>Undangan dan daftar penerima akan tersedia saat fitur berbagi hadir.</p>
          </section>
        </div>
        {capsule.capabilities.canDelete &&
          <button className="outline danger-action" disabled={busy} onClick={() => setConfirming(true)}>Hapus draf</button>}
        {confirming && <CapsuleDialog confirmDelete title={'Hapus draf “' + capsule.title + '”?'}
          description="Draf ini akan dihapus permanen." onClose={closeDelete}>
          {deleteError && <p className="error" role="alert">{deleteError}</p>}
          <div className="capsule-actions">
            <button className="outline" type="button" onClick={closeDelete} disabled={busy}>Batal</button>
            <button className="button danger-button" type="button" onClick={remove} disabled={busy}>
              {busy ? 'Menghapus…' : 'Hapus draf'}
            </button>
          </div>
        </CapsuleDialog>}
      </>}
    </main>
  );
}
