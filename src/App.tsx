/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { AuthGateView } from './components/AuthGateView';
import { ClassroomView } from './components/ClassroomView';
import { Dashboard } from './components/Dashboard';
import { auth } from './firebase';
import { useClassroom } from './hooks/useClassroom';
import { syncUserProfile } from './services/classroomDb';
import type { ClassroomRoom } from './shared/types';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [invitedRoomId, setInvitedRoomId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room')?.trim().toUpperCase();
    return code || null;
  });

  const classroom = useClassroom();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        syncUserProfile(firebaseUser).catch(() => {});
      }
    });
    return unsubscribe;
  }, []);

  const clearInvite = () => {
    setInvitedRoomId(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore restricted history API contexts
    }
  };

  const handleEnterRoom = async (room: ClassroomRoom, micOn: boolean, camOn: boolean) => {
    if (!user) return;
    const name = user.displayName || user.email?.split('@')[0] || 'Participante';
    await classroom.joinRoom({
      room,
      userId: user.uid,
      name,
      micOn,
      camOn,
    });
  };

  const handleSignOut = async () => {
    if (classroom.joined) classroom.leaveRoom();
    await signOut(auth).catch(() => {});
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Carregando AulaViva...
      </div>
    );
  }

  if (!user) {
    return <AuthGateView invitedRoomCode={invitedRoomId} />;
  }

  if (classroom.joined && classroom.roomState && classroom.currentUser && classroom.selfId) {
    return (
      <ClassroomView
        connected={classroom.connected}
        selfId={classroom.selfId}
        currentUser={classroom.currentUser}
        roomState={classroom.roomState}
        remotePointers={classroom.remotePointers}
        remoteDrafts={classroom.remoteDrafts}
        notices={classroom.notices}
        localStream={classroom.localStream}
        localScreenStream={classroom.localScreenStream}
        remoteStreams={classroom.remoteStreams}
        remoteScreenStream={classroom.remoteScreenStream}
        mediaError={classroom.mediaError}
        onToggleMic={classroom.toggleMic}
        onToggleCam={classroom.toggleCam}
        onToggleHand={classroom.toggleHand}
        onStartScreenShare={classroom.startScreenShare}
        onStopScreenShare={classroom.stopScreenShare}
        onLeave={() => {
          classroom.leaveRoom();
          clearInvite();
        }}
        onSendWs={classroom.sendWs}
        onNotify={classroom.addNotice}
      />
    );
  }

  return (
    <Dashboard
      user={user}
      invitedRoomId={invitedRoomId}
      onClearInvite={clearInvite}
      onEnterRoom={handleEnterRoom}
      onSignOut={handleSignOut}
    />
  );
}
