import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import LibraryView, { type FolderSummary, type SourceSummary } from '../home/LibraryView';
import SourceView from '../home/SourceView';
import type { VideoBundle } from '../storage/videos';
import '../index.css';
import samplePage from './home-design-previews/placeholder.png';
const renderPage = async () => ({ url: samplePage, width: 541, height: 700 });
const sections = [
  { id: 'parent', title: 'Foundations of algorithms', level: 1, anchors: [{ page: 1 }, { page: 12 }] },
  { id: 'child', title: 'Arrays and sequences', level: 2, anchors: [{ page: 2 }, { page: 6 }] },
  { id: 'example', title: 'Finding an element', level: 3, anchors: [{ page: 3 }, { page: 4 }] },
  { id: 'cost', title: 'The cost of a search', level: 3, anchors: [{ page: 5 }, { page: 6 }] },
  { id: 'lists', title: 'Linked lists', level: 2, anchors: [{ page: 7 }, { page: 12 }] },
  { id: 'other', title: 'Trees and traversal', level: 1, anchors: [{ page: 13 }, { page: 20 }] },
  { id: 'binary', title: 'Binary trees', level: 2, anchors: [{ page: 14 }, { page: 20 }] },
];
function Check() {
  const [folders, setFolders] = useState<FolderSummary[]>(Array.from({ length: 4 }, (_, i) => ({ id: String(i), name: ['Algorithms', 'Statistics', 'Operating systems', 'Linear algebra'][i], emoji: '📚', sourceCount: i === 0 ? 1 : 0 })));
  const [sources, setSources] = useState<SourceSummary[]>([{ id: 'source', name: 'Algorithms.pdf', pdfPath: '/test.pdf', folderId: '0', pageCount: 20 }, { id: 'notes', name: 'Lecture notes.docx', pdfPath: '/notes.docx' }]);
  const [videos, setVideos] = useState<VideoBundle[]>([{ id: 'video', title: 'Arrays explained', createdAt: Date.now(), complete: true, source: { pdfPath: '/test.pdf', sectionId: 'child', sectionTitle: 'Arrays' }, scenes: [] }]);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(new URLSearchParams(location.search).has('source') ? 'source' : null);
  const [generated, setGenerated] = useState('');
  const home = () => { setFolderId(null); setSourceId(null); };
  const source = sources.find(s => s.id === sourceId);
  const deleteVideo = (id: string) => setVideos(v => v.filter(item => item.id !== id));
  return <>{source ? <SourceView source={source} folderName={folders.find(f => f.id === folderId)?.name} sections={sections} videos={videos} onBack={() => setSourceId(null)} onHome={home} onOpenVideo={() => {}} onDeleteVideo={deleteVideo}
    renderPage={renderPage} onGenerate={(ids, detail) => setGenerated(`${ids.join(',')}|${detail}`)} />
    : <LibraryView folders={folders} sources={sources.filter(s => !folderId || s.folderId === folderId)} videos={videos} folder={folders.find(f => f.id === folderId)} onSettings={() => {}} onOpenFolder={setFolderId} onBack={() => setFolderId(null)} onHome={home} onOpenSource={setSourceId} onOpenVideo={() => {}} onChoosePdf={() => {}} onDropFiles={() => {}}
      onCreateFolder={(name, emoji) => setFolders(f => [...f, { id: name, name, emoji, sourceCount: 0 }])}
      onRenameFolder={(id, name) => setFolders(f => f.map(item => item.id === id ? { ...item, name } : item))}
      onDeleteFolder={id => { setFolders(f => f.filter(item => item.id !== id)); setSources(s => s.map(item => item.folderId === id ? { ...item, folderId: null } : item)); setFolderId(null); }}
      onMoveSource={(id, folderId) => setSources(s => s.map(item => item.id === id ? { ...item, folderId } : item))} onDeleteVideo={deleteVideo} />}
    <output id="check-result" hidden>{generated}</output></>;
}
createRoot(document.getElementById('root')!).render(<Check />);
