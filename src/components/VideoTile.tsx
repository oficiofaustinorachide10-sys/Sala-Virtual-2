import React, { useEffect, useRef } from 'react';
import { Hand, Mic, MicOff, Pin, Volume2 } from 'lucide-react';
import type { Participant } from '../shared/types';

interface VideoTileProps {
  participant: Participant;
  stream: MediaStream | null;
  isSelf: boolean;
  variant?: 'spotlight' | 'speaker';
}

export const VideoTile: React.FC<VideoTileProps> = ({
  participant,
  stream,
  isSelf,
  variant = 'speaker',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream) {
      el.srcObject = stream;
    } else {
      el.srcObject = null;
    }
  }, [stream, participant.camOn]);

  const hasLiveVideo =
    participant.camOn &&
    stream &&
    stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);

  const initials = participant.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-slate-900 border transition-colors ${
        participant.speaking
          ? 'border-sky-400 ring-1 ring-sky-400/50'
          : participant.role === 'teacher'
            ? 'border-slate-700'
            : 'border-slate-800'
      } ${variant === 'spotlight' ? 'aspect-video w-full' : 'aspect-video w-full'}`}
    >
      {hasLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isSelf}
          className={`w-full h-full object-cover ${isSelf ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-950/90 px-3">
          {/* Keep audio playback active for remote unmuted speakers even with camera off */}
          {!isSelf && stream && (
            <audio
              autoPlay
              ref={(audioEl) => {
                if (audioEl && audioEl.srcObject !== stream) {
                  audioEl.srcObject = stream;
                }
              }}
            />
          )}
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center text-base font-semibold text-white"
            style={{ backgroundColor: participant.color }}
          >
            {initials || 'P'}
          </div>
          <span className="mt-2 text-xs text-slate-400 truncate max-w-full">
            Câmera desligada
          </span>
        </div>
      )}

      {/* Contrast Scrim & Status Bar */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2 text-xs text-white">
          <span className="font-medium truncate">
            {participant.name}
            {isSelf ? ' (Você)' : ''}
          </span>
          <span className="text-slate-300 shrink-0">·</span>
          <span className="text-slate-300 shrink-0">
            {participant.role === 'teacher' ? 'Professor' : 'Aluno'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {participant.speaking && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300">
              <Volume2 className="w-3.5 h-3.5" />
              <span>Falando</span>
            </span>
          )}
          {participant.handRaised && (
            <span
              title="Mão levantada"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300"
            >
              <Hand className="w-3.5 h-3.5" />
            </span>
          )}
          {participant.spotlighted && participant.role === 'student' && (
            <span
              title="Com a palavra"
              className="inline-flex items-center text-sky-300"
            >
              <Pin className="w-3.5 h-3.5" />
            </span>
          )}
          {participant.micOn ? (
            <Mic className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <MicOff className="w-3.5 h-3.5 text-red-400" />
          )}
        </div>
      </div>
    </div>
  );
};
