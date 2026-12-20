import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileUp,
  Grid,
  LayoutGrid,
  Monitor,
  MonitorOff,
  PenTool,
  Plus,
  Presentation,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  BoardObject,
  DrawTool,
  EphemeralPointer,
  PresentationDeck,
  StageMode,
  UserRole,
} from '../shared/types';
import { processAndUploadPresentationFiles } from '../utils/documentRenderer';
import { WhiteboardCanvas, WhiteboardToolbar } from './WhiteboardCanvas';

interface StageAreaProps {
  stageMode: StageMode;
  whiteboardPages: string[];
  currentWhiteboardPageIndex: number;
  boardObjects: Record<string, BoardObject[]>;
  presentation: PresentationDeck | null;
  screenSharerId: string | null;
  screenSharerName: string | null;
  localScreenStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  remotePointers: Record<string, EphemeralPointer>;
  remoteDrafts: Record<string, BoardObject>;
  selfId: string;
  selfName: string;
  role: UserRole;
  canDraw: boolean;
  onChangeStageMode: (mode: StageMode) => void;
  onSelectWhiteboardPage: (index: number) => void;
  onAddWhiteboardPage: () => void;
  onAddObject: (obj: BoardObject) => void;
  onUpsertObject: (obj: BoardObject) => void;
  onPreviewObject: (boardId: string, obj: BoardObject | null) => void;
  onDeleteObject: (boardId: string, objectId: string) => void;
  onClearBoard: (boardId: string) => void;
  onPointerMove: (boardId: string, x: number, y: number, kind: 'cursor' | 'laser', active: boolean) => void;
  onSetPresentation: (deck: PresentationDeck) => void;
  onChangePresentationPage: (page: number) => void;
  onStartScreenShare: () => void;
  onStopScreenShare: () => void;
  onNotify: (msg: string, tone?: 'info' | 'warning' | 'error') => void;
  externalFileInputRef?: React.RefObject<HTMLInputElement | null>;
}

export const StageArea: React.FC<StageAreaProps> = ({
  stageMode,
  whiteboardPages,
  currentWhiteboardPageIndex,
  boardObjects,
  presentation,
  screenSharerId,
  screenSharerName,
  localScreenStream,
  remoteScreenStream,
  remotePointers,
  remoteDrafts,
  selfId,
  selfName,
  role,
  canDraw,
  onChangeStageMode,
  onSelectWhiteboardPage,
  onAddWhiteboardPage,
  onAddObject,
  onUpsertObject,
  onPreviewObject,
  onDeleteObject,
  onClearBoard,
  onPointerMove,
  onSetPresentation,
  onChangePresentationPage,
  onStartScreenShare,
  onStopScreenShare,
  onNotify,
  externalFileInputRef,
}) => {
  const [showGrid, setShowGrid] = useState(true);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [showAnnotationsOnDoc, setShowAnnotationsOnDoc] = useState(true);
  const [annTool, setAnnTool] = useState<DrawTool>('pen');
  const [annColor, setAnnColor] = useState<string>('#DC2626');
  const [annWidth, setAnnWidth] = useState<number>(4);
  const [zoom, setZoom] = useState(100);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  const internalFileInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = externalFileInputRef || internalFileInputRef;
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  const activeScreenStream =
    screenSharerId === selfId ? localScreenStream : remoteScreenStream;

  useEffect(() => {
    const el = screenVideoRef.current;
    if (!el) return;
    el.srcObject = activeScreenStream || null;
  }, [activeScreenStream, stageMode]);

  const handleFilesSelected = async (files: FileList | File[]) => {
    if (role !== 'teacher') {
      onNotify('Apenas o professor pode carregar documentos e apresentações.', 'warning');
      return;
    }
    setUploading(true);
    setUploadProgress(5);
    setUploadStatus('Iniciando processamento visual...');
    try {
      const deck = await processAndUploadPresentationFiles(
        files,
        selfName,
        (current, total, statusText) => {
          setUploadStatus(statusText);
          setUploadProgress(total > 0 ? Math.round((current / total) * 100) : 20);
        }
      );
      onSetPresentation(deck);
      onNotify(
        `Apresentação "${deck.title}" carregada (${deck.totalPages} ${
          deck.totalPages === 1 ? 'página' : 'páginas'
        }).`,
        'info'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao processar arquivo visual.',
        'error'
      );
    } finally {
      setUploading(false);
      setUploadStatus('');
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const currentWbId =
    whiteboardPages[currentWhiteboardPageIndex] || whiteboardPages[0] || 'wb-1';

  const currentPresPage = presentation?.currentPage || 1;
  const currentPresUrl = presentation?.pageUrls[currentPresPage - 1] || '';
  const presAnnotationBoardId = presentation
    ? `pres-${presentation.id}-p${currentPresPage}`
    : 'pres-none';

  return (
    <div className="flex flex-col h-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
      {/* Stage Mode & Page Navigation Header */}
      <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-3">
        {/* Segmented Stage Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-xl">
          <button
            type="button"
            disabled={role !== 'teacher'}
            onClick={() => onChangeStageMode('whiteboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
              stageMode === 'whiteboard'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Lousa Digital</span>
          </button>

          <button
            type="button"
            disabled={role !== 'teacher' && !presentation}
            onClick={() => {
              if (role === 'teacher') onChangeStageMode('presentation');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-default ${
              stageMode === 'presentation'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Presentation className="w-3.5 h-3.5" />
            <span>Apresentação</span>
          </button>

          <button
            type="button"
            disabled={role !== 'teacher' && !screenSharerId}
            onClick={() => {
              if (screenSharerId) {
                onChangeStageMode('screenshare');
              } else if (role === 'teacher') {
                onStartScreenShare();
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-default ${
              stageMode === 'screenshare'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Compartilhar Tela</span>
          </button>
        </div>

        {/* Context-Specific Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {stageMode === 'whiteboard' && (
            <>
              <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg p-1">
                <button
                  type="button"
                  title="Quadro anterior"
                  disabled={role !== 'teacher' || currentWhiteboardPageIndex <= 0}
                  onClick={() => onSelectWhiteboardPage(currentWhiteboardPageIndex - 1)}
                  className="p-1 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div className="flex items-center gap-1 max-w-[260px] overflow-x-auto">
                  {whiteboardPages.map((pageId, idx) => (
                    <button
                      key={pageId}
                      type="button"
                      disabled={role !== 'teacher'}
                      onClick={() => onSelectWhiteboardPage(idx)}
                      className={`px-2 py-1 rounded text-xs font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-default ${
                        idx === currentWhiteboardPageIndex
                          ? 'bg-sky-600 text-white font-semibold'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      Q{idx + 1}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  title="Próximo quadro"
                  disabled={
                    role !== 'teacher' ||
                    currentWhiteboardPageIndex >= whiteboardPages.length - 1
                  }
                  onClick={() => onSelectWhiteboardPage(currentWhiteboardPageIndex + 1)}
                  className="p-1 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                {canDraw && (
                  <button
                    type="button"
                    title="Criar novo quadro"
                    onClick={onAddWhiteboardPage}
                    className="inline-flex items-center gap-1 px-2 py-1 ml-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Novo</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                title="Alternar grade pontilhada"
                onClick={() => setShowGrid((g) => !g)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  showGrid
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grade</span>
              </button>
            </>
          )}

          {stageMode === 'presentation' && (
            <>
              {presentation && (
                <div className="flex items-center gap-1.5">
                  <span className="hidden xl:inline text-xs text-slate-400 truncate max-w-[180px]">
                    {presentation.title}
                  </span>
                  <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-1.5 py-1">
                    <button
                      type="button"
                      disabled={role !== 'teacher' || currentPresPage <= 1}
                      onClick={() => onChangePresentationPage(currentPresPage - 1)}
                      className="p-1 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                      title="Página anterior"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2 font-mono text-xs tabular-nums text-slate-200">
                      {String(currentPresPage).padStart(2, '0')} /{' '}
                      {String(presentation.totalPages).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      disabled={
                        role !== 'teacher' || currentPresPage >= presentation.totalPages
                      }
                      onClick={() => onChangePresentationPage(currentPresPage + 1)}
                      className="p-1 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                      title="Próxima página"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Zoom */}
                  <div className="hidden sm:flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(75, z - 25))}
                      className="p-1 text-slate-300 hover:text-white cursor-pointer"
                      title="Diminuir zoom"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono text-xs tabular-nums text-slate-300 px-1">
                      {zoom}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(200, z + 25))}
                      className="p-1 text-slate-300 hover:text-white cursor-pointer"
                      title="Aumentar zoom"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Thumbnails toggle */}
                  <button
                    type="button"
                    onClick={() => setShowThumbnails((s) => !s)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      showThumbnails
                        ? 'bg-slate-800 border-slate-700 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Páginas</span>
                  </button>

                  {/* Annotation overlay toggle */}
                  <button
                    type="button"
                    onClick={() => setShowAnnotationsOnDoc((s) => !s)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      showAnnotationsOnDoc
                        ? 'bg-sky-600/20 border-sky-500/60 text-sky-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Anotar</span>
                  </button>
                </div>
              )}

              {role === 'teacher' && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span>{presentation ? 'Trocar arquivo' : 'Carregar arquivo'}</span>
                </button>
              )}
            </>
          )}

          {stageMode === 'screenshare' && role === 'teacher' && (
            <button
              type="button"
              onClick={screenSharerId === selfId ? onStopScreenShare : onStartScreenShare}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-colors cursor-pointer ${
                screenSharerId === selfId
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-sky-600 hover:bg-sky-500'
              }`}
            >
              {screenSharerId === selfId ? (
                <>
                  <MonitorOff className="w-3.5 h-3.5" />
                  <span>Parar compartilhamento</span>
                </>
              ) : (
                <>
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Compartilhar minha tela</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.pptx,.docx,.png,.jpg,.jpeg,.webp,.svg,.gif"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files);
          }
        }}
      />

      {/* Main Stage Body */}
      <div className="relative flex-1 min-h-0 flex">
        {stageMode === 'whiteboard' && (
          <WhiteboardCanvas
            boardId={currentWbId}
            objects={boardObjects[currentWbId] || []}
            remotePointers={remotePointers}
            remoteDrafts={remoteDrafts}
            selfId={selfId}
            selfName={selfName}
            role={role}
            canDraw={canDraw}
            showGrid={showGrid}
            onAddObject={onAddObject}
            onUpsertObject={onUpsertObject}
            onPreviewObject={onPreviewObject}
            onDeleteObject={onDeleteObject}
            onClearBoard={onClearBoard}
            onPointerMove={onPointerMove}
          />
        )}

        {stageMode === 'presentation' && (
          <div
            onDragOver={(e) => {
              if (role !== 'teacher') return;
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (role === 'teacher' && e.dataTransfer.files.length > 0) {
                handleFilesSelected(e.dataTransfer.files);
              }
            }}
            className="flex-1 min-h-0 flex relative bg-slate-950"
          >
            {/* Optional Page Thumbnails Strip */}
            {presentation && showThumbnails && (
              <div className="w-40 border-r border-slate-800 bg-slate-900/90 overflow-y-auto p-2 space-y-2 shrink-0">
                {presentation.pageUrls.map((url, idx) => {
                  const pNum = idx + 1;
                  const active = pNum === currentPresPage;
                  return (
                    <button
                      key={url}
                      type="button"
                      disabled={role !== 'teacher'}
                      onClick={() => onChangePresentationPage(pNum)}
                      className={`w-full text-left rounded-lg overflow-hidden border p-1 transition-colors cursor-pointer disabled:cursor-default ${
                        active
                          ? 'border-sky-500 bg-sky-950/40'
                          : 'border-slate-800 hover:border-slate-700 bg-slate-950'
                      }`}
                    >
                      <img
                        src={url}
                        alt={`Página ${pNum}`}
                        className="w-full aspect-video object-contain bg-white rounded"
                      />
                      <span className="block mt-1 text-[11px] font-mono tabular-nums text-slate-300 text-center">
                        Pág. {pNum}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Document Visual Page Viewport */}
            <div className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
              {uploading ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-3">
                    <p className="text-sm font-semibold text-white">{uploadStatus}</p>
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-500 transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-xs font-mono tabular-nums text-slate-400">
                      {uploadProgress}% concluído
                    </p>
                  </div>
                </div>
              ) : presentation ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  {/* Visual Page + Aligned Annotation Canvas */}
                  <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-4 bg-slate-950">
                    <div
                      style={{
                        width: `${zoom}%`,
                        maxWidth: zoom === 100 ? '100%' : 'none',
                      }}
                      className="relative flex items-center justify-center h-full max-h-full"
                    >
                      <div className="relative inline-flex items-center justify-center max-w-full max-h-full shadow-2xl rounded-lg overflow-hidden bg-white">
                        <img
                          src={currentPresUrl}
                          alt={`${presentation.title} - Página ${currentPresPage}`}
                          className="max-w-full max-h-[calc(100vh-290px)] w-auto h-auto object-contain select-none pointer-events-none block"
                        />
                        {showAnnotationsOnDoc && (
                          <div className="absolute inset-0">
                            <WhiteboardCanvas
                              boardId={presAnnotationBoardId}
                              objects={boardObjects[presAnnotationBoardId] || []}
                              remotePointers={remotePointers}
                              remoteDrafts={remoteDrafts}
                              selfId={selfId}
                              selfName={selfName}
                              role={role}
                              canDraw={canDraw}
                              transparent
                              showGrid={false}
                              hideToolbar
                              tool={annTool}
                              color={annColor}
                              width={annWidth}
                              onToolChange={setAnnTool}
                              onColorChange={setAnnColor}
                              onWidthChange={setAnnWidth}
                              onAddObject={onAddObject}
                              onUpsertObject={onUpsertObject}
                              onPreviewObject={onPreviewObject}
                              onDeleteObject={onDeleteObject}
                              onClearBoard={onClearBoard}
                              onPointerMove={onPointerMove}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  {showAnnotationsOnDoc && (canDraw || role === 'teacher') && (
                    <WhiteboardToolbar
                      tool={annTool}
                      color={annColor}
                      width={annWidth}
                      role={role}
                      showExport={false}
                      onToolChange={setAnnTool}
                      onColorChange={setAnnColor}
                      onWidthChange={setAnnWidth}
                      onUndo={() => {
                        const objs = boardObjects[presAnnotationBoardId] || [];
                        for (let i = objs.length - 1; i >= 0; i--) {
                          if (role === 'teacher' || objs[i].authorId === selfId) {
                            onDeleteObject(presAnnotationBoardId, objs[i].id);
                            break;
                          }
                        }
                      }}
                      onClear={() => onClearBoard(presAnnotationBoardId)}
                    />
                  )}
                </div>
              ) : (
                <div
                  className={`flex-1 flex flex-col items-center justify-center p-8 text-center transition-colors ${
                    dragOver ? 'bg-sky-950/30 border-2 border-dashed border-sky-500 m-4 rounded-xl' : ''
                  }`}
                >
                  <div className="max-w-md space-y-4">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-sky-400">
                      <Presentation className="w-7 h-7" />
                    </div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      Exibição visual de documentos e slides
                    </h2>
                    <p className="text-sm text-slate-400 leading-relaxed">
                      {role === 'teacher'
                        ? 'Carregue um PDF, apresentação (PPTX), documento (DOCX) ou sequência de imagens. Cada página será exibida exatamente como é, página por página, para toda a turma.'
                        : 'Aguardando o professor carregar um arquivo de apresentação para exibição em tela.'}
                    </p>
                    {role === 'teacher' && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold text-white transition-colors cursor-pointer"
                      >
                        <FileUp className="w-4 h-4" />
                        <span>Selecionar PDF, Slides ou Documento</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {stageMode === 'screenshare' && (
          <div className="flex-1 min-h-0 bg-slate-950 flex flex-col items-center justify-center relative p-4">
            {activeScreenStream ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2">
                <div className="text-xs text-slate-300 font-medium">
                  Compartilhamento de tela ativo · {screenSharerName || 'Professor'}
                </div>
                <video
                  ref={screenVideoRef}
                  autoPlay
                  playsInline
                  muted={screenSharerId === selfId}
                  className="max-w-full max-h-[calc(100%-28px)] rounded-xl border border-slate-800 bg-black object-contain"
                />
              </div>
            ) : (
              <div className="max-w-md text-center space-y-3">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-sky-400">
                  <Monitor className="w-7 h-7" />
                </div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Compartilhamento de tela
                </h2>
                <p className="text-sm text-slate-400">
                  {role === 'teacher'
                    ? 'Clique abaixo para compartilhar sua tela inteira, janela ou guia do navegador com os alunos.'
                    : 'Nenhum compartilhamento de tela ativo no momento.'}
                </p>
                {role === 'teacher' && (
                  <button
                    type="button"
                    onClick={onStartScreenShare}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Monitor className="w-4 h-4" />
                    <span>Iniciar compartilhamento de tela</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
