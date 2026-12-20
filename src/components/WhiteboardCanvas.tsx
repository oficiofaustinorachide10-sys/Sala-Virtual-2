import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Download,
  Eraser,
  Highlighter,
  Lock,
  Minus,
  Pen,
  Pointer,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import type {
  BoardObject,
  DrawTool,
  EphemeralPointer,
  StrokePoint,
  UserRole,
} from '../shared/types';

export const BOARD_COLORS = [
  '#0F172A',
  '#0284C7',
  '#DC2626',
  '#059669',
  '#D97706',
  '#7C3AED',
];

export const BOARD_WIDTHS = [2, 4, 8, 14];

function distToSegment(p: StrokePoint, v: StrokePoint, w: StrokePoint): number {
  const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
  if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
  let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
}

function hitTestObject(obj: BoardObject, pt: StrokePoint, threshold = 0.02): boolean {
  if (obj.points.length === 0) return false;
  if (obj.tool === 'text') {
    const p = obj.points[0];
    const estWidth = Math.max(0.08, Math.min(0.45, (obj.text?.length || 4) * 0.012));
    return pt.x >= p.x - 0.01 && pt.x <= p.x + estWidth && pt.y >= p.y - 0.01 && pt.y <= p.y + 0.07;
  }
  if (obj.tool === 'rect' && obj.points.length >= 2) {
    const [a, b] = obj.points;
    const minX = Math.min(a.x, b.x) - threshold;
    const maxX = Math.max(a.x, b.x) + threshold;
    const minY = Math.min(a.y, b.y) - threshold;
    const maxY = Math.max(a.y, b.y) + threshold;
    if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) return false;
    return (
      distToSegment(pt, a, { x: b.x, y: a.y }) < threshold ||
      distToSegment(pt, { x: b.x, y: a.y }, b) < threshold ||
      distToSegment(pt, b, { x: a.x, y: b.y }) < threshold ||
      distToSegment(pt, { x: a.x, y: b.y }, a) < threshold
    );
  }
  if (obj.tool === 'circle' && obj.points.length >= 2) {
    const [a, b] = obj.points;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const rx = Math.max(0.01, Math.abs(b.x - a.x) / 2);
    const ry = Math.max(0.01, Math.abs(b.y - a.y) / 2);
    const norm = ((pt.x - cx) / rx) ** 2 + ((pt.y - cy) / ry) ** 2;
    return Math.abs(Math.sqrt(norm) - 1) < 0.18;
  }
  for (let i = 0; i < obj.points.length - 1; i++) {
    if (distToSegment(pt, obj.points[i], obj.points[i + 1]) < threshold) {
      return true;
    }
  }
  return Math.hypot(pt.x - obj.points[0].x, pt.y - obj.points[0].y) < threshold;
}

function drawBoardObject(
  ctx: CanvasRenderingContext2D,
  obj: BoardObject,
  w: number,
  h: number
) {
  if (obj.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = obj.color;
  ctx.fillStyle = obj.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const scaleFactor = Math.max(0.6, w / 1100);
  const strokeW =
    obj.tool === 'highlighter'
      ? obj.width * 3.2 * scaleFactor
      : obj.width * scaleFactor;
  ctx.lineWidth = strokeW;

  if (obj.tool === 'highlighter') {
    ctx.globalAlpha = 0.32;
  }

  if (obj.tool === 'pen' || obj.tool === 'highlighter') {
    const pts = obj.points;
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x * w, pts[0].y * h, strokeW / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = ((pts[i].x + pts[i + 1].x) / 2) * w;
        const midY = ((pts[i].y + pts[i + 1].y) / 2) * h;
        ctx.quadraticCurveTo(pts[i].x * w, pts[i].y * h, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * w, last.y * h);
      ctx.stroke();
    }
  } else if (obj.tool === 'line' && obj.points.length >= 2) {
    const [a, b] = obj.points;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.stroke();
  } else if (obj.tool === 'arrow' && obj.points.length >= 2) {
    const [a, b] = obj.points;
    const x1 = a.x * w;
    const y1 = a.y * h;
    const x2 = b.x * w;
    const y2 = b.y * h;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(12, strokeW * 3.2);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6),
      y2 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6),
      y2 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  } else if (obj.tool === 'rect' && obj.points.length >= 2) {
    const [a, b] = obj.points;
    const rx = Math.min(a.x, b.x) * w;
    const ry = Math.min(a.y, b.y) * h;
    const rw = Math.abs(b.x - a.x) * w;
    const rh = Math.abs(b.y - a.y) * h;
    ctx.strokeRect(rx, ry, rw, rh);
  } else if (obj.tool === 'circle' && obj.points.length >= 2) {
    const [a, b] = obj.points;
    const cx = ((a.x + b.x) / 2) * w;
    const cy = ((a.y + b.y) / 2) * h;
    const rx = Math.abs(b.x - a.x) * (w / 2);
    const ry = Math.abs(b.y - a.y) * (h / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (obj.tool === 'text' && obj.text) {
    const [a] = obj.points;
    const fontSize = Math.max(16, Math.round((14 + obj.width * 1.6) * scaleFactor));
    ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = obj.text.split('\n');
    const lineHeight = fontSize * 1.3;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, a.x * w, a.y * h + idx * lineHeight);
    });
  }

  ctx.restore();
}

export interface WhiteboardToolbarProps {
  tool: DrawTool;
  color: string;
  width: number;
  role: UserRole;
  showExport?: boolean;
  onToolChange: (t: DrawTool) => void;
  onColorChange: (c: string) => void;
  onWidthChange: (w: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onExport?: () => void;
}

export const WhiteboardToolbar: React.FC<WhiteboardToolbarProps> = ({
  tool,
  color,
  width,
  role,
  showExport = true,
  onToolChange,
  onColorChange,
  onWidthChange,
  onUndo,
  onClear,
  onExport,
}) => {
  const toolButtons: { id: DrawTool; label: string; icon: React.ReactNode }[] = [
    { id: 'pen', label: 'Caneta', icon: <Pen className="w-4 h-4" /> },
    { id: 'highlighter', label: 'Marca-texto', icon: <Highlighter className="w-4 h-4" /> },
    { id: 'eraser', label: 'Borracha', icon: <Eraser className="w-4 h-4" /> },
    { id: 'line', label: 'Linha', icon: <Minus className="w-4 h-4" /> },
    { id: 'arrow', label: 'Seta', icon: <ArrowUpRight className="w-4 h-4" /> },
    { id: 'rect', label: 'Retângulo', icon: <Square className="w-4 h-4" /> },
    { id: 'circle', label: 'Círculo', icon: <Circle className="w-4 h-4" /> },
    { id: 'text', label: 'Texto ao vivo', icon: <Type className="w-4 h-4" /> },
    { id: 'laser', label: 'Laser', icon: <Pointer className="w-4 h-4" /> },
  ];

  return (
    <div className="bg-slate-900/95 border-t border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-1 overflow-x-auto">
        {toolButtons.map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.label}
            onClick={() => onToolChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tool === item.id
                ? 'bg-sky-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {item.icon}
            <span className="hidden xl:inline">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1.5">
          {BOARD_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              title={`Cor ${swatch}`}
              onClick={() => onColorChange(swatch)}
              style={{ backgroundColor: swatch }}
              className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                color === swatch
                  ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110'
                  : 'opacity-80 hover:opacity-100'
              }`}
            />
          ))}
        </div>

        <div className="h-4 w-px bg-slate-700" />

        <div className="flex items-center gap-1">
          {BOARD_WIDTHS.map((wVal) => (
            <button
              key={wVal}
              type="button"
              title={`Espessura ${wVal}px`}
              onClick={() => onWidthChange(wVal)}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                width === wVal ? 'bg-slate-700' : 'hover:bg-slate-800'
              }`}
            >
              <span
                className="rounded-full bg-slate-100"
                style={{
                  width: `${Math.min(12, wVal + 2)}px`,
                  height: `${Math.min(12, wVal + 2)}px`,
                }}
              />
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-slate-700" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Desfazer último traço"
            onClick={onUndo}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Desfazer</span>
          </button>

          {showExport && onExport && (
            <button
              type="button"
              title="Baixar imagem da lousa"
              onClick={onExport}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {role === 'teacher' && (
            <button
              type="button"
              title="Limpar anotações atuais"
              onClick={onClear}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-300 hover:bg-red-950/60 hover:text-red-200 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Limpar</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface WhiteboardCanvasProps {
  boardId: string;
  objects: BoardObject[];
  remotePointers: Record<string, EphemeralPointer>;
  remoteDrafts?: Record<string, BoardObject>;
  selfId: string;
  selfName: string;
  role: UserRole;
  canDraw: boolean;
  transparent?: boolean;
  showGrid?: boolean;
  hideToolbar?: boolean;
  tool?: DrawTool;
  color?: string;
  width?: number;
  onToolChange?: (t: DrawTool) => void;
  onColorChange?: (c: string) => void;
  onWidthChange?: (w: number) => void;
  onAddObject: (obj: BoardObject) => void;
  onUpsertObject: (obj: BoardObject) => void;
  onPreviewObject?: (boardId: string, obj: BoardObject | null) => void;
  onDeleteObject: (boardId: string, objectId: string) => void;
  onClearBoard: (boardId: string) => void;
  onPointerMove: (
    boardId: string,
    x: number,
    y: number,
    kind: 'cursor' | 'laser',
    active: boolean
  ) => void;
}

interface TextDraftState {
  id: string;
  x: number;
  y: number;
  value: string;
}

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  boardId,
  objects,
  remotePointers,
  remoteDrafts = {},
  selfId,
  selfName,
  role,
  canDraw,
  transparent = false,
  showGrid = true,
  hideToolbar = false,
  tool: controlledTool,
  color: controlledColor,
  width: controlledWidth,
  onToolChange,
  onColorChange,
  onWidthChange,
  onAddObject,
  onUpsertObject,
  onPreviewObject,
  onDeleteObject,
  onClearBoard,
  onPointerMove,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [internalTool, setInternalTool] = useState<DrawTool>('pen');
  const [internalColor, setInternalColor] = useState<string>('#0F172A');
  const [internalWidth, setInternalWidth] = useState<number>(4);

  const tool = controlledTool ?? internalTool;
  const color = controlledColor ?? internalColor;
  const width = controlledWidth ?? internalWidth;

  const setTool = onToolChange ?? setInternalTool;
  const setColor = onColorChange ?? setInternalColor;
  const setWidth = onWidthChange ?? setInternalWidth;

  const [draftObject, setDraftObject] = useState<BoardObject | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraftState | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 960, h: 540 });

  const isDrawingRef = useRef(false);
  const lastPointerEmitRef = useRef(0);
  const lastPreviewEmitRef = useRef(0);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Close active text box cleanly if user switches board page
  useEffect(() => {
    setTextDraft(null);
    setDraftObject(null);
    isDrawingRef.current = false;
  }, [boardId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width: cw, height: ch } = entry.contentRect;
        if (cw > 10 && ch > 10) {
          setCanvasSize({ w: Math.round(cw), h: Math.round(ch) });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (textDraft) {
      window.setTimeout(() => textInputRef.current?.focus(), 10);
    }
  }, [textDraft?.id]);

  // Render board objects, remote live drafts, and own local draft
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvasSize.w * dpr;
    canvas.height = canvasSize.h * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasSize.w, canvasSize.h);

    if (!transparent) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasSize.w, canvasSize.h);

      if (showGrid) {
        ctx.fillStyle = '#E2E8F0';
        const step = 28;
        for (let x = step; x < canvasSize.w; x += step) {
          for (let y = step; y < canvasSize.h; y += step) {
            ctx.fillRect(x, y, 1.5, 1.5);
          }
        }
      }
    }

    for (const obj of objects) {
      // Avoid double-drawing the text object currently being edited inline
      if (textDraft && obj.id === textDraft.id) continue;
      drawBoardObject(ctx, obj, canvasSize.w, canvasSize.h);
    }

    for (const remoteDraft of Object.values(remoteDrafts)) {
      if (remoteDraft && remoteDraft.boardId === boardId && remoteDraft.authorId !== selfId) {
        drawBoardObject(ctx, remoteDraft, canvasSize.w, canvasSize.h);
      }
    }

    if (draftObject) {
      drawBoardObject(ctx, draftObject, canvasSize.w, canvasSize.h);
    }
  }, [objects, draftObject, remoteDrafts, textDraft, canvasSize, transparent, showGrid, boardId, selfId]);

  const getNormPoint = useCallback((clientX: number, clientY: number): StrokePoint => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  }, []);

  const emitPointerThrottled = useCallback(
    (pt: StrokePoint, kind: 'cursor' | 'laser', active: boolean) => {
      const now = Date.now();
      if (!active || now - lastPointerEmitRef.current > 45) {
        lastPointerEmitRef.current = now;
        onPointerMove(boardId, pt.x, pt.y, kind, active);
      }
    },
    [boardId, onPointerMove]
  );

  const eraseAt = useCallback(
    (pt: StrokePoint) => {
      for (let i = objects.length - 1; i >= 0; i--) {
        const obj = objects[i];
        if (role !== 'teacher' && obj.authorId !== selfId) continue;
        if (hitTestObject(obj, pt)) {
          onDeleteObject(boardId, obj.id);
          break;
        }
      }
    },
    [boardId, objects, onDeleteObject, role, selfId]
  );

  const emitLiveText = useCallback(
    (draft: TextDraftState) => {
      if (!draft.value) {
        onDeleteObject(boardId, draft.id);
        return;
      }
      onUpsertObject({
        id: draft.id,
        boardId,
        authorId: selfId,
        authorName: selfName,
        tool: 'text',
        color,
        width,
        points: [{ x: draft.x, y: draft.y }],
        text: draft.value,
        createdAt: Date.now(),
      });
    },
    [boardId, color, onDeleteObject, onUpsertObject, selfId, selfName, width]
  );

  const commitTextDraft = useCallback(() => {
    if (!textDraft) return;
    if (!textDraft.value.trim()) {
      onDeleteObject(boardId, textDraft.id);
    } else {
      onUpsertObject({
        id: textDraft.id,
        boardId,
        authorId: selfId,
        authorName: selfName,
        tool: 'text',
        color,
        width,
        points: [{ x: textDraft.x, y: textDraft.y }],
        text: textDraft.value,
        createdAt: Date.now(),
      });
    }
    setTextDraft(null);
  }, [boardId, color, onDeleteObject, onUpsertObject, selfId, selfName, textDraft, width]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw && tool !== 'laser') return;
    const pt = getNormPoint(e.clientX, e.clientY);

    if (tool === 'laser') {
      isDrawingRef.current = true;
      emitPointerThrottled(pt, 'laser', true);
      return;
    }

    if (tool === 'text') {
      if (textDraft) {
        commitTextDraft();
      }
      // Allow clicking directly onto an existing text block to edit/erase live!
      const hitText = [...objects]
        .reverse()
        .find(
          (obj) =>
            obj.tool === 'text' &&
            (role === 'teacher' || obj.authorId === selfId) &&
            hitTestObject(obj, pt)
        );
      if (hitText && hitText.points[0]) {
        setTextDraft({
          id: hitText.id,
          x: hitText.points[0].x,
          y: hitText.points[0].y,
          value: hitText.text || '',
        });
      } else {
        setTextDraft({
          id: crypto.randomUUID(),
          x: pt.x,
          y: pt.y,
          value: '',
        });
      }
      return;
    }

    if (tool === 'eraser') {
      isDrawingRef.current = true;
      eraseAt(pt);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;

    const newObj: BoardObject = {
      id: crypto.randomUUID(),
      boardId,
      authorId: selfId,
      authorName: selfName,
      tool,
      color,
      width,
      points: tool === 'pen' || tool === 'highlighter' ? [pt] : [pt, pt],
      createdAt: Date.now(),
    };
    setDraftObject(newObj);
    onPreviewObject?.(boardId, newObj);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormPoint(e.clientX, e.clientY);

    if (tool === 'laser') {
      if (isDrawingRef.current) {
        emitPointerThrottled(pt, 'laser', true);
      }
      return;
    }

    if (canDraw) {
      emitPointerThrottled(pt, 'cursor', true);
    }

    if (!isDrawingRef.current) return;

    if (tool === 'eraser') {
      eraseAt(pt);
      return;
    }

    setDraftObject((prev) => {
      if (!prev) return null;
      let next: BoardObject;
      if (prev.tool === 'pen' || prev.tool === 'highlighter') {
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0025) {
          return prev;
        }
        next = { ...prev, points: [...prev.points, pt] };
      } else {
        next = { ...prev, points: [prev.points[0], pt] };
      }

      const now = Date.now();
      if (onPreviewObject && now - lastPreviewEmitRef.current > 35) {
        lastPreviewEmitRef.current = now;
        onPreviewObject(boardId, next);
      }
      return next;
    });
  };

  const finishStroke = () => {
    if (tool === 'laser') {
      isDrawingRef.current = false;
      onPointerMove(boardId, 0, 0, 'laser', false);
      return;
    }
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    if (draftObject) {
      onPreviewObject?.(boardId, null);
      onAddObject(draftObject);
      setDraftObject(null);
    }
  };

  const handlePointerLeave = () => {
    onPointerMove(boardId, 0, 0, tool === 'laser' ? 'laser' : 'cursor', false);
    if (isDrawingRef.current) {
      finishStroke();
    }
  };

  const handleUndo = () => {
    for (let i = objects.length - 1; i >= 0; i--) {
      if (role === 'teacher' || objects[i].authorId === selfId) {
        onDeleteObject(boardId, objects[i].id);
        break;
      }
    }
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `aulaviva-${boardId}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const visiblePointers = Object.values(remotePointers).filter(
    (p) => p.active && p.boardId === boardId && p.participantId !== selfId
  );

  const fontSize = Math.max(16, Math.round((14 + width * 1.6) * Math.max(0.6, canvasSize.w / 1100)));

  return (
    <div className="relative w-full h-full flex flex-col">
      <div
        ref={containerRef}
        className={`relative flex-1 w-full h-full overflow-hidden select-none ${
          transparent ? 'bg-transparent' : 'bg-white'
        }`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={handlePointerLeave}
          className={`w-full h-full block touch-none ${
            !canDraw && tool !== 'laser'
              ? 'cursor-not-allowed'
              : tool === 'text'
                ? 'cursor-text'
                : 'cursor-crosshair'
          }`}
        />

        {/* Real-time live typing & erasing textarea (broadcasts every character instantly!) */}
        {textDraft && (
          <textarea
            ref={textInputRef}
            rows={Math.max(1, textDraft.value.split('\n').length)}
            value={textDraft.value}
            onChange={(e) => {
              const updated = { ...textDraft, value: e.target.value };
              setTextDraft(updated);
              emitLiveText(updated);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                commitTextDraft();
              }
            }}
            onBlur={commitTextDraft}
            placeholder="Digite em tempo real..."
            style={{
              left: `${Math.min(72, Math.max(1, textDraft.x * 100))}%`,
              top: `${Math.min(82, Math.max(1, textDraft.y * 100))}%`,
              color,
              fontSize: `${fontSize}px`,
              lineHeight: 1.3,
            }}
            className="absolute z-20 px-2 py-0.5 font-semibold bg-white/95 border border-sky-500 rounded-md shadow-sm focus:outline-none min-w-[200px] max-w-[60%] resize-none"
          />
        )}

        {visiblePointers.map((ptr) => (
          <div
            key={ptr.participantId}
            style={{
              left: `${ptr.x * 100}%`,
              top: `${ptr.y * 100}%`,
            }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20 transition-transform duration-75"
          >
            {ptr.kind === 'laser' ? (
              <div className="relative flex items-center justify-center">
                <div className="w-4 h-4 rounded-full bg-red-500/80 ring-4 ring-red-500/30" />
                <span className="ml-5 px-1.5 py-0.5 rounded bg-slate-900/90 text-[11px] font-medium text-white whitespace-nowrap">
                  {ptr.name}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <div
                  className="w-2.5 h-2.5 rounded-full border border-white"
                  style={{ backgroundColor: ptr.color }}
                />
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium text-white whitespace-nowrap"
                  style={{ backgroundColor: ptr.color }}
                >
                  {ptr.name}
                </span>
              </div>
            )}
          </div>
        ))}

        {!canDraw && !transparent && (
          <div className="absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/85 text-xs font-medium text-slate-200">
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            <span>Desenho bloqueado pelo professor</span>
          </div>
        )}
      </div>

      {!hideToolbar && (canDraw || role === 'teacher') && (
        <WhiteboardToolbar
          tool={tool}
          color={color}
          width={width}
          role={role}
          showExport={!transparent}
          onToolChange={setTool}
          onColorChange={setColor}
          onWidthChange={setWidth}
          onUndo={handleUndo}
          onClear={() => onClearBoard(boardId)}
          onExport={handleExportPng}
        />
      )}
    </div>
  );
};
