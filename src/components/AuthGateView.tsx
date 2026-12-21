import React, { useState } from 'react';
import {
  FileCheck2,
  Lock,
  PenTool,
  Presentation,
  Users,
} from 'lucide-react';
import { isSupabaseConfigured, signInWithGoogle } from '../supabase';

interface AuthGateViewProps {
  invitedRoomCode?: string | null;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({ invitedRoomCode }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setError(null);
    if (!isSupabaseConfigured) {
      setError(
        'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no ambiente e nos Secrets do GitHub para ativar o login com Google via Supabase.'
      );
      return;
    }
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('cancel')) {
        setError('Login cancelado. Clique novamente para entrar com sua conta Google.');
      } else {
        setError('Não foi possível iniciar o login com Google no Supabase. Verifique o provedor Google e as URLs de redirecionamento.');
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between gap-8 max-w-6xl w-full mx-auto">
        <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          AulaViva
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm text-slate-400">
          <span className="whitespace-nowrap shrink-0">Salas Privadas</span>
          <span className="whitespace-nowrap shrink-0">Lousa em Tempo Real</span>
          <span className="whitespace-nowrap shrink-0">Lista de Presença</span>
          <span className="whitespace-nowrap shrink-0">PDF Protegido</span>
        </nav>
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {loading ? 'Conectando...' : 'Entrar com Google'}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            {invitedRoomCode && (
              <div className="text-xs font-medium text-sky-400">
                Convite para a sala <span className="font-mono text-sky-300">{invitedRoomCode}</span>
              </div>
            )}

            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white leading-tight text-balance">
              Sua sala de aula virtual privada, sincronizada em tempo real
            </h1>

            <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-xl">
              Entre com sua conta Google para criar suas aulas ou acessar a sala enviada pelo professor. A presença é registrada automaticamente após 10 minutos, sem nomes duplicados.
            </p>

            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-900 font-semibold text-sm transition-colors cursor-pointer w-full sm:w-auto"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{loading ? 'Conectando...' : 'Continuar com conta Google'}</span>
              </button>

              {error && (
                <p className="text-xs text-red-400 leading-relaxed max-w-lg">{error}</p>
              )}

              <p className="text-xs text-slate-500">
                Ao criar uma sala você é automaticamente o professor. Ao entrar por um link compartilhado você participa como aluno.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-2">
              <Lock className="w-5 h-5 text-sky-400" />
              <h2 className="font-display text-sm font-semibold text-white">Salas privadas por link</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Cada sala fica visível apenas para quem a criou. Alunos entram exclusivamente pelo link compartilhado.
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-2">
              <PenTool className="w-5 h-5 text-sky-400" />
              <h2 className="font-display text-sm font-semibold text-white">Quadro e digitação ao vivo</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Tudo que o professor digita, apaga ou desenha aparece em tempo real, com múltiplos quadros alternáveis.
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-2">
              <FileCheck2 className="w-5 h-5 text-emerald-400" />
              <h2 className="font-display text-sm font-semibold text-white">Presença automática (10 min)</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Lista gerada em PDF protegido contra edição e notificação individual para cada aluno.
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-2">
              <Users className="w-5 h-5 text-sky-400" />
              <h2 className="font-display text-sm font-semibold text-white">Economia de banda</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Exibe somente o vídeo do professor em destaque e de quem está falando no momento.
              </p>
            </div>

            <div className="sm:col-span-2 bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex items-start gap-3">
              <Presentation className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="font-display text-sm font-semibold text-white">
                  Documentos e slides fiéis ao original
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Carregue PDFs, apresentações e documentos para exibição visual página por página, exatamente como uma imagem, sem extração de texto.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
