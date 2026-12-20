import { signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Camera,
  Check,
  Clapperboard,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Send,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  canonicalFriendshipId,
  db,
  handleFirestoreError,
  isValidUsernameFormat,
  normalizeUsername,
} from '../firebase';
import type {
  CatalogSourceId,
  ChatMessageItem,
  FriendshipItem,
  SharedWatchActivity,
  UserProfile,
} from '../types';
import { AuthPanel } from './AuthModal';
import { AvatarUploader, UserAvatar } from './UserAvatar';

function formatMessageTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeActivityTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString();
}

const CHAT_STARTERS = [
  'Hey! Watching anything good right now?',
  'Any movie recommendations for tonight?',
  'Want to watch a series together?',
] as const;

interface FriendsSectionProps {
  firebaseUser: User | null;
  authReady: boolean;
  profile: UserProfile | null;
  needsUsernameSetup: boolean;
  onProfileChange: (next: UserProfile | null) => void;
  onWatchSharedMovie: (
    url: string,
    title: string,
    source: CatalogSourceId | 'extractor',
    posterUrl?: string,
  ) => void;
  pendingShareMovie?: { title: string; url: string } | null;
  onClearPendingShareMovie?: () => void;
  initialFriendshipId?: string | null;
  onClearInitialFriendshipId?: () => void;
  onActiveFriendshipChange?: (friendshipId: string | null) => void;
}

export function FriendsSection({
  firebaseUser,
  authReady,
  profile,
  needsUsernameSetup,
  onProfileChange,
  onWatchSharedMovie,
  pendingShareMovie,
  onClearPendingShareMovie,
  initialFriendshipId,
  onClearInitialFriendshipId,
  onActiveFriendshipChange,
}: FriendsSectionProps) {
  const [friendUsernameInput, setFriendUsernameInput] = useState('');
  const [addingFriend, setAddingFriend] = useState(false);
  const [friendActionMsg, setFriendActionMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [friendshipsA, setFriendshipsA] = useState<FriendshipItem[]>([]);
  const [friendshipsB, setFriendshipsB] = useState<FriendshipItem[]>([]);
  const [selectedFriendshipId, setSelectedFriendshipId] = useState<string | null>(null);

  const [friendAvatars, setFriendAvatars] = useState<Record<string, string | undefined>>({});
  const [brokenPosters, setBrokenPosters] = useState<Record<string, boolean>>({});
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [friendSearch, setFriendSearch] = useState('');
  const [confirmUnfriendId, setConfirmUnfriendId] = useState<string | null>(null);
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);

  const [editingName, setEditingName] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const [sharingToggleBusy, setSharingToggleBusy] = useState(false);
  const [activityFeed, setActivityFeed] = useState<SharedWatchActivity[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  // Merge userA & userB friendship listeners cleanly
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) {
      setFriendshipsA([]);
      setFriendshipsB([]);
      return;
    }
    const uid = firebaseUser.uid;
    const qA = query(collection(db, 'friendships'), where('userA', '==', uid), limit(50));
    const qB = query(collection(db, 'friendships'), where('userB', '==', uid), limit(50));

    const unsubA = onSnapshot(
      qA,
      (snap) => {
        setFriendshipsA(snap.docs.map((d) => d.data() as FriendshipItem));
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'friendships');
        } catch {
          setSectionError('Unable to sync your friends list right now.');
        }
      },
    );

    const unsubB = onSnapshot(
      qB,
      (snap) => {
        setFriendshipsB(snap.docs.map((d) => d.data() as FriendshipItem));
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'friendships');
        } catch {
          setSectionError('Unable to sync incoming friend requests right now.');
        }
      },
    );

    return () => {
      unsubA();
      unsubB();
    };
  }, [authReady, firebaseUser, profile]);

  const allFriendships = useMemo(() => {
    const map = new Map<string, FriendshipItem>();
    for (const f of [...friendshipsA, ...friendshipsB]) {
      map.set(f.id, f);
    }
    return Array.from(map.values());
  }, [friendshipsA, friendshipsB]);

  const acceptedFriends = useMemo(
    () => allFriendships.filter((f) => f.status === 'accepted'),
    [allFriendships],
  );

  const incomingRequests = useMemo(
    () =>
      allFriendships.filter(
        (f) => f.status === 'pending' && profile && f.requesterId !== profile.uid,
      ),
    [allFriendships, profile],
  );

  const outgoingRequests = useMemo(
    () =>
      allFriendships.filter(
        (f) => f.status === 'pending' && profile && f.requesterId === profile.uid,
      ),
    [allFriendships, profile],
  );

  // Jump straight to a conversation when opened via a message notification
  useEffect(() => {
    if (!initialFriendshipId) return;
    if (acceptedFriends.some((f) => f.id === initialFriendshipId)) {
      setSelectedFriendshipId(initialFriendshipId);
      onClearInitialFriendshipId?.();
    }
  }, [initialFriendshipId, acceptedFriends, onClearInitialFriendshipId]);

  // Auto-select first accepted friend when none selected
  useEffect(() => {
    if (acceptedFriends.length === 0) {
      setSelectedFriendshipId(null);
      return;
    }
    if (!selectedFriendshipId || !acceptedFriends.some((f) => f.id === selectedFriendshipId)) {
      setSelectedFriendshipId(acceptedFriends[0].id);
    }
  }, [acceptedFriends, selectedFriendshipId]);

  // Inform parent which chat is currently visible so notifications don't double-fire for it
  useEffect(() => {
    onActiveFriendshipChange?.(selectedFriendshipId);
    return () => {
      onActiveFriendshipChange?.(null);
    };
  }, [selectedFriendshipId, onActiveFriendshipChange]);

  const activeFriendship = useMemo(
    () => acceptedFriends.find((f) => f.id === selectedFriendshipId) || null,
    [acceptedFriends, selectedFriendshipId],
  );

  const getFriendMeta = useCallback(
    (f: FriendshipItem) => {
      if (!profile) {
        return { uid: f.userB, username: f.userBUsername, displayName: f.userBDisplayName };
      }
      if (f.userA === profile.uid) {
        return { uid: f.userB, username: f.userBUsername, displayName: f.userBDisplayName };
      }
      return { uid: f.userA, username: f.userAUsername, displayName: f.userADisplayName };
    },
    [profile],
  );

  // Hydrate custom PFPs for accepted friends via bounded one-time reads
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile || acceptedFriends.length === 0) {
      setFriendAvatars({});
      return;
    }

    let cancelled = false;
    const targetUids = acceptedFriends.slice(0, 20).map((f) => getFriendMeta(f).uid);

    void Promise.all(
      targetUids.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'avatars', uid));
          if (!snap.exists()) return [uid, undefined] as const;
          const data = snap.data() as { avatarData?: unknown };
          return [
            uid,
            typeof data.avatarData === 'string' ? data.avatarData : undefined,
          ] as const;
        } catch {
          return [uid, undefined] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string | undefined> = {};
      for (const [uid, avatarData] of entries) {
        if (avatarData) next[uid] = avatarData;
      }
      setFriendAvatars(next);
    });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, profile, acceptedFriends, getFriendMeta]);

  // Live listener for active 1-on-1 chat messages
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeFriendship) {
      setMessages([]);
      return;
    }
    const fid = activeFriendship.id;
    const msgPath = `friendships/${fid}/messages`;
    const q = query(
      collection(db, 'friendships', fid, 'messages'),
      where('friendshipId', '==', fid),
      limit(100),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ChatMessageItem[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const ts = data.createdAt as { toMillis?: () => number } | undefined;
          return {
            id: String(data.id || d.id),
            friendshipId: String(data.friendshipId || fid),
            senderId: String(data.senderId || ''),
            senderUsername: String(data.senderUsername || ''),
            text: String(data.text || ''),
            sharedMovieTitle:
              typeof data.sharedMovieTitle === 'string' ? data.sharedMovieTitle : undefined,
            sharedMovieUrl:
              typeof data.sharedMovieUrl === 'string' ? data.sharedMovieUrl : undefined,
            createdAtMs: ts?.toMillis ? ts.toMillis() : Date.now(),
          };
        });
        list.sort((a, b) => a.createdAtMs - b.createdAtMs);
        setMessages(list);
        setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, msgPath);
        } catch {
          setSectionError('Unable to load chat messages right now.');
        }
      },
    );

    return unsub;
  }, [authReady, firebaseUser, activeFriendship]);

  // Load "Movies Watched by Friends" feed using bounded one-time reads
  const refreshFriendActivity = useCallback(async () => {
    if (!authReady || !firebaseUser || !profile || acceptedFriends.length === 0) {
      setActivityFeed([]);
      return;
    }

    setActivityLoading(true);
    try {
      const targetFriends = acceptedFriends.slice(0, 15);
      const allItems: SharedWatchActivity[] = [];

      await Promise.all(
        targetFriends.map(async (f) => {
          const friend = getFriendMeta(f);
          const colPath = `users/${friend.uid}/sharedWatches`;
          try {
            const snap = await getDocs(
              query(
                collection(db, 'users', friend.uid, 'sharedWatches'),
                where('ownerId', '==', friend.uid),
                limit(8),
              ),
            );
            for (const d of snap.docs) {
              const data = d.data() as Record<string, unknown>;
              const ts = data.watchedAt as { toMillis?: () => number } | undefined;
              allItems.push({
                id: `${friend.uid}_${d.id}`,
                ownerId: friend.uid,
                ownerUsername: String(data.ownerUsername || friend.username),
                ownerDisplayName: friend.displayName,
                title: String(data.title || 'Untitled'),
                siteName: String(data.siteName || 'StreamVault'),
                source:
                  data.source === 'horizon' || data.source === 'sodium' || data.source === 'rust'
                    ? data.source
                    : 'extractor',
                pageUrl: String(data.pageUrl || ''),
                posterUrl: typeof data.posterUrl === 'string' ? data.posterUrl : undefined,
                watchedAtMs: ts?.toMillis ? ts.toMillis() : 0,
              });
            }
          } catch (err) {
            try {
              handleFirestoreError(err, OperationType.LIST, colPath);
            } catch {
              // Skip individual friend feeds if sharing was just toggled off
            }
          }
        }),
      );

      allItems.sort((a, b) => b.watchedAtMs - a.watchedAtMs);
      setActivityFeed(allItems.slice(0, 24));
      setBrokenPosters({});
    } finally {
      setActivityLoading(false);
    }
  }, [authReady, firebaseUser, profile, acceptedFriends, getFriendMeta]);

  useEffect(() => {
    void refreshFriendActivity();
  }, [refreshFriendActivity]);

  const handleToggleShareWatchHistory = async () => {
    if (!profile || sharingToggleBusy) return;
    const nextShare = !profile.shareWatchHistory;
    setSharingToggleBusy(true);
    setSectionError(null);
    const userPath = `users/${profile.uid}`;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        shareWatchHistory: nextShare,
        updatedAt: serverTimestamp(),
      });

      // When turned OFF, immediately remove existing shared watch entries so friends see nothing
      if (!nextShare) {
        const snap = await getDocs(
          query(
            collection(db, 'users', profile.uid, 'sharedWatches'),
            where('ownerId', '==', profile.uid),
            limit(50),
          ),
        );
        await Promise.all(
          snap.docs.map((d) =>
            deleteDoc(doc(db, 'users', profile.uid, 'sharedWatches', d.id)).catch(() => {}),
          ),
        );
      }

      onProfileChange({ ...profile, shareWatchHistory: nextShare });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      } catch {
        setSectionError('Could not update watch sharing setting right now.');
      }
    } finally {
      setSharingToggleBusy(false);
    }
  };

  const handleSendFriendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFriendActionMsg(null);

    const targetUsername = normalizeUsername(friendUsernameInput);
    if (!isValidUsernameFormat(targetUsername)) {
      setFriendActionMsg({
        type: 'err',
        text: 'Enter a valid username (3–24 lowercase letters, numbers, or _).',
      });
      return;
    }
    if (targetUsername === profile.username) {
      setFriendActionMsg({ type: 'err', text: 'You cannot add yourself as a friend.' });
      return;
    }

    setAddingFriend(true);
    try {
      let targetSnap;
      try {
        targetSnap = await getDoc(doc(db, 'usernames', targetUsername));
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `usernames/${targetUsername}`);
        } catch {
          setFriendActionMsg({
            type: 'err',
            text: 'Could not look up that username right now. Please try again.',
          });
        }
        return;
      }

      if (!targetSnap.exists()) {
        setFriendActionMsg({
          type: 'err',
          text: `No StreamVault account found with username "@${targetUsername}".`,
        });
        return;
      }

      const targetData = targetSnap.data() as {
        uid: string;
        username: string;
        displayName: string;
      };
      const fid = canonicalFriendshipId(profile.uid, targetData.uid);

      const existingLocal = allFriendships.find((f) => f.id === fid);
      if (existingLocal) {
        setFriendActionMsg({
          type: 'err',
          text:
            existingLocal.status === 'accepted'
              ? `You and @${targetUsername} are already friends.`
              : `A friend request with @${targetUsername} is already pending.`,
        });
        return;
      }

      const isUserA = profile.uid < targetData.uid;
      const userA = isUserA ? profile.uid : targetData.uid;
      const userB = isUserA ? targetData.uid : profile.uid;
      const userAUsername = isUserA ? profile.username : targetData.username;
      const userBUsername = isUserA ? targetData.username : profile.username;
      const rawA = isUserA ? profile.displayName : targetData.displayName;
      const rawB = isUserA ? targetData.displayName : profile.displayName;
      const userADisplayName = (rawA?.trim() || userAUsername).slice(
        0,
        BLUEPRINT_LIMITS.displayNameMax,
      );
      const userBDisplayName = (rawB?.trim() || userBUsername).slice(
        0,
        BLUEPRINT_LIMITS.displayNameMax,
      );

      try {
        await setDoc(doc(db, 'friendships', fid), {
          id: fid,
          userA,
          userB,
          userAUsername,
          userBUsername,
          userADisplayName,
          userBDisplayName,
          requesterId: profile.uid,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, `friendships/${fid}`);
        } catch {
          setFriendActionMsg({
            type: 'err',
            text: 'Could not send friend request right now. Please try again.',
          });
        }
        return;
      }

      setFriendUsernameInput('');
      setFriendActionMsg({
        type: 'ok',
        text: `Friend request sent to @${targetUsername}.`,
      });
    } finally {
      setAddingFriend(false);
    }
  };

  const handleAcceptRequest = async (friendshipId: string) => {
    setSectionError(null);
    try {
      await updateDoc(doc(db, 'friendships', friendshipId), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      setSelectedFriendshipId(friendshipId);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `friendships/${friendshipId}`);
      } catch {
        setSectionError('Could not accept friend request right now.');
      }
    }
  };

  const handleDeleteFriendship = async (friendshipId: string) => {
    setSectionError(null);
    setConfirmUnfriendId(null);
    try {
      await deleteDoc(doc(db, 'friendships', friendshipId));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `friendships/${friendshipId}`);
      } catch {
        setSectionError('Could not update friendship right now.');
      }
    }
  };

  const handleSaveDisplayName = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || savingName) return;
    const trimmed = displayNameDraft.trim().slice(0, BLUEPRINT_LIMITS.displayNameMax);
    if (!trimmed) {
      setSectionError('Display name cannot be empty.');
      return;
    }
    if (trimmed === profile.displayName) {
      setEditingName(false);
      return;
    }

    setSavingName(true);
    setSectionError(null);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: trimmed,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'usernames', profile.username), {
        displayName: trimmed,
      }).catch(() => {});
      onProfileChange({ ...profile, displayName: trimmed });
      setEditingName(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
      } catch {
        setSectionError('Could not update your display name right now.');
      }
    } finally {
      setSavingName(false);
    }
  };

  const handleSendChatMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !activeFriendship) return;
    const text = chatInput.trim().slice(0, BLUEPRINT_LIMITS.messageMax);
    if (!text && !pendingShareMovie) return;

    setSendingChat(true);
    setSectionError(null);
    const fid = activeFriendship.id;
    const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const msgPath = `friendships/${fid}/messages/${msgId}`;

    try {
      const payload: Record<string, unknown> = {
        id: msgId,
        friendshipId: fid,
        senderId: profile.uid,
        senderUsername: profile.username,
        text: text || `Check out "${pendingShareMovie?.title}"`,
        createdAt: serverTimestamp(),
      };
      if (pendingShareMovie) {
        payload.sharedMovieTitle = pendingShareMovie.title.slice(0, BLUEPRINT_LIMITS.titleMax);
        payload.sharedMovieUrl = pendingShareMovie.url.slice(0, BLUEPRINT_LIMITS.urlMax);
      }
      await setDoc(doc(db, 'friendships', fid, 'messages', msgId), payload);
      setChatInput('');
      onClearPendingShareMovie?.();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, msgPath);
      } catch {
        setSectionError('Could not send message. Please try again.');
      }
    } finally {
      setSendingChat(false);
    }
  };

  const filteredAcceptedFriends = useMemo(() => {
    const q = friendSearch.trim().toLowerCase();
    if (!q) return acceptedFriends;
    return acceptedFriends.filter((f) => {
      const meta = getFriendMeta(f);
      return (
        meta.displayName.toLowerCase().includes(q) ||
        meta.username.toLowerCase().includes(q)
      );
    });
  }, [acceptedFriends, friendSearch, getFriendMeta]);

  const jumpToFriendChat = (friendUid: string) => {
    const match = acceptedFriends.find((f) => f.userA === friendUid || f.userB === friendUid);
    if (!match) return;
    setSelectedFriendshipId(match.id);
    setTimeout(() => chatInputRef.current?.focus(), 60);
  };

  if (!authReady) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] py-16 text-sm text-[var(--sv-muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--sv-accent)]" />
        <span>Checking account session…</span>
      </div>
    );
  }

  if (!firebaseUser || !profile || needsUsernameSetup) {
    return (
      <div className="py-4">
        <AuthPanel
          firebaseUser={firebaseUser}
          profile={profile}
          needsUsernameSetup={needsUsernameSetup}
          onProfileReady={(next) => onProfileChange(next)}
        />
      </div>
    );
  }

  const activeFriendMeta = activeFriendship ? getFriendMeta(activeFriendship) : null;

  return (
    <div className="space-y-6">
      {sectionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-400"
        >
          <span>{sectionError}</span>
          <button
            type="button"
            onClick={() => setSectionError(null)}
            className="text-red-300 hover:text-white"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Profile, Custom PFP & Activity Privacy Control */}
      <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => setShowAvatarEditor((v) => !v)}
              className="group relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[var(--sv-accent)]"
              title="Customize profile picture"
            >
              <UserAvatar src={profile.avatarData} name={profile.displayName} size="lg" />
              <span className="absolute -right-0.5 -bottom-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--sv-border)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm transition group-hover:scale-105">
                <Camera className="h-3 w-3" />
              </span>
            </button>

            <div className="min-w-0 space-y-1">
              {editingName ? (
                <form onSubmit={(e) => void handleSaveDisplayName(e)} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={displayNameDraft}
                    onChange={(e) => setDisplayNameDraft(e.target.value)}
                    maxLength={BLUEPRINT_LIMITS.displayNameMax}
                    autoFocus
                    className="w-44 rounded-lg border border-[var(--sv-accent)] bg-[var(--sv-bg)] px-2.5 py-1 text-sm font-semibold text-[var(--sv-text)] focus:outline-none sm:w-56"
                    aria-label="Edit display name"
                  />
                  <button
                    type="submit"
                    disabled={savingName}
                    className="rounded-lg bg-[var(--sv-accent)] px-2.5 py-1 text-xs font-semibold text-[var(--sv-accent-fg)] disabled:opacity-60"
                  >
                    {savingName ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="rounded-lg border border-[var(--sv-border)] px-2 py-1 text-xs text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-display text-lg font-bold text-[var(--sv-text)]">
                    {profile.displayName}
                  </h1>
                  <button
                    type="button"
                    onClick={() => {
                      setDisplayNameDraft(profile.displayName);
                      setEditingName(true);
                    }}
                    className="rounded p-1 text-[var(--sv-muted)] transition hover:bg-[var(--sv-bg)] hover:text-[var(--sv-accent)]"
                    title="Edit display name"
                    aria-label="Edit display name"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-xs text-[var(--sv-muted)]">
                    @{profile.username}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--sv-muted)] tabular-nums">
                <span>
                  {acceptedFriends.length} {acceptedFriends.length === 1 ? 'friend' : 'friends'}
                </span>
                {incomingRequests.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--sv-accent)]">
                      {incomingRequests.length} incoming{' '}
                      {incomingRequests.length === 1 ? 'request' : 'requests'}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setShowAvatarEditor((v) => !v)}
                  className="font-sans text-xs font-medium text-[var(--sv-accent)] underline-offset-4 hover:underline"
                >
                  {showAvatarEditor ? 'Hide photo editor' : 'Edit PFP'}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Privacy Toggle: Turn friend watch-activity ON/OFF */}
            <button
              type="button"
              role="switch"
              aria-checked={profile.shareWatchHistory}
              disabled={sharingToggleBusy}
              onClick={() => void handleToggleShareWatchHistory()}
              className="inline-flex items-center gap-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2 text-left transition hover:border-[var(--sv-accent)] disabled:opacity-60"
            >
              {profile.shareWatchHistory ? (
                <Eye className="h-4 w-4 text-emerald-500" />
              ) : (
                <EyeOff className="h-4 w-4 text-[var(--sv-muted)]" />
              )}
              <div>
                <div className="text-xs font-semibold text-[var(--sv-text)]">
                  Share Watched Movies
                </div>
                <div className="text-[11px] text-[var(--sv-muted)]">
                  {profile.shareWatchHistory ? 'Visible to friends (ON)' : 'Private mode (OFF)'}
                </div>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
                  profile.shareWatchHistory
                    ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)]'
                    : 'border-[var(--sv-border)] bg-[var(--sv-surface-2)]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full transition ${
                    profile.shareWatchHistory
                      ? 'translate-x-4.5 bg-[var(--sv-accent-fg)]'
                      : 'translate-x-0.5 bg-[var(--sv-muted)]'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                void signOut(auth);
                onProfileChange(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2.5 text-xs font-medium whitespace-nowrap text-[var(--sv-muted)] transition hover:border-red-500/40 hover:text-red-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {showAvatarEditor && (
          <div className="mt-4 border-t border-[var(--sv-border)] pt-4">
            <AvatarUploader
              uid={profile.uid}
              displayName={profile.displayName}
              currentAvatar={profile.avatarData}
              onAvatarUpdated={(nextAvatar) =>
                onProfileChange({ ...profile, avatarData: nextAvatar })
              }
            />
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Add Friend + Requests + Friends List */}
        <div className="space-y-4 lg:col-span-4">
          {/* Add Friend */}
          <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4">
            <h2 className="font-display text-sm font-semibold text-[var(--sv-text)]">
              Add Friend
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--sv-muted)]">
              Invite anyone on StreamVault by their username.
            </p>
            <form onSubmit={handleSendFriendRequest} className="mt-2.5 flex gap-2">
              <input
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={friendUsernameInput}
                onChange={(e) => setFriendUsernameInput(e.target.value)}
                placeholder="Enter friend's username"
                className="min-w-0 flex-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2 font-mono text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 focus:border-[var(--sv-accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={addingFriend}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
              >
                {addingFriend ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                <span>Add</span>
              </button>
            </form>
            {friendActionMsg && (
              <p
                className={`mt-2 text-xs ${
                  friendActionMsg.type === 'ok' ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {friendActionMsg.text}
              </p>
            )}
          </section>

          {/* Pending Requests */}
          {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                  Friend Requests
                </h2>
                <span className="font-mono text-xs text-[var(--sv-muted)] tabular-nums">
                  {incomingRequests.length + outgoingRequests.length}
                </span>
              </div>
              <div className="mt-2.5 space-y-2">
                {incomingRequests.map((req) => {
                  const friend = getFriendMeta(req);
                  return (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar name={friend.displayName} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--sv-text)]">
                            {friend.displayName}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--sv-muted)]">
                            @{friend.username}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleAcceptRequest(req.id)}
                          className="rounded-md bg-[var(--sv-accent)] p-1.5 text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
                          title="Accept friend request"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteFriendship(req.id)}
                          className="rounded-md border border-[var(--sv-border)] p-1.5 text-[var(--sv-muted)] transition hover:text-red-400"
                          title="Decline request"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {outgoingRequests.map((req) => {
                  const friend = getFriendMeta(req);
                  return (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar name={friend.displayName} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[var(--sv-text)]">
                            @{friend.username}
                          </div>
                          <div className="text-[11px] text-[var(--sv-muted)]">Pending approval</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFriendship(req.id)}
                        className="rounded-md border border-[var(--sv-border)] px-2 py-1 text-[11px] text-[var(--sv-muted)] transition hover:text-red-400"
                      >
                        Cancel
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Friends List */}
          <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                Friends ({acceptedFriends.length})
              </h2>
              <Users className="h-4 w-4 text-[var(--sv-muted)]" />
            </div>

            {acceptedFriends.length > 4 && (
              <div className="relative mt-2.5">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sv-muted)]" />
                <input
                  type="text"
                  value={friendSearch}
                  onChange={(e) => setFriendSearch(e.target.value)}
                  placeholder="Filter friends…"
                  className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] py-1.5 pr-3 pl-8 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 focus:border-[var(--sv-accent)] focus:outline-none"
                />
              </div>
            )}

            {acceptedFriends.length === 0 ? (
              <p className="mt-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-4 text-center text-xs text-[var(--sv-muted)]">
                No friends yet. Add someone by their username above to chat and share movies.
              </p>
            ) : filteredAcceptedFriends.length === 0 ? (
              <p className="mt-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-4 text-center text-xs text-[var(--sv-muted)]">
                No friends match &ldquo;{friendSearch}&rdquo;.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5">
                {filteredAcceptedFriends.map((f) => {
                  const friend = getFriendMeta(f);
                  const active = activeFriendship?.id === f.id;
                  const confirmingRemove = confirmUnfriendId === f.id;
                  return (
                    <div
                      key={f.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition ${
                        active
                          ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)]'
                          : 'border-[var(--sv-border)] bg-[var(--sv-bg)] hover:border-[var(--sv-muted)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFriendshipId(f.id);
                          setConfirmUnfriendId(null);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <UserAvatar
                          src={friendAvatars[friend.uid]}
                          name={friend.displayName}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-[var(--sv-text)]">
                            {friend.displayName}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--sv-muted)]">
                            @{friend.username}
                          </div>
                        </div>
                      </button>

                      {confirmingRemove ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteFriendship(f.id)}
                            className="rounded border border-red-500/50 bg-red-500/15 px-2 py-1 text-[11px] font-semibold text-red-300"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmUnfriendId(null)}
                            className="rounded border border-[var(--sv-border)] px-1.5 py-1 text-[11px] text-[var(--sv-muted)]"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmUnfriendId(f.id)}
                          className="rounded p-1.5 text-[var(--sv-muted)] transition hover:text-red-400"
                          title="Remove friend"
                          aria-label={`Remove ${friend.displayName}`}
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Friend Chat + Movies Watched by Friends */}
        <div className="space-y-6 lg:col-span-8">
          {/* Friend Chat */}
          <section className="flex h-[430px] flex-col rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--sv-border)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {activeFriendMeta ? (
                  <UserAvatar
                    src={friendAvatars[activeFriendMeta.uid]}
                    name={activeFriendMeta.displayName}
                    size="sm"
                  />
                ) : (
                  <MessageSquare className="h-4 w-4 text-[var(--sv-accent)]" />
                )}
                <div className="min-w-0">
                  <h2 className="truncate font-display text-sm font-semibold text-[var(--sv-text)]">
                    {activeFriendMeta ? activeFriendMeta.displayName : 'Friend Chat'}
                  </h2>
                  {activeFriendMeta && (
                    <div className="font-mono text-[11px] text-[var(--sv-muted)]">
                      @{activeFriendMeta.username}
                    </div>
                  )}
                </div>
              </div>
              {activeFriendship && (
                <span className="font-mono text-[11px] text-[var(--sv-muted)] tabular-nums">
                  {messages.length} {messages.length === 1 ? 'message' : 'messages'}
                </span>
              )}
            </div>

            {!activeFriendship ? (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--sv-muted)]">
                <MessageSquare className="mb-2 h-8 w-8 opacity-40" />
                <p>Select or add a friend on the left to start chatting and sharing movies.</p>
              </div>
            ) : (
              <>
                <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                  {messages.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center py-6 text-center">
                      <p className="text-xs text-[var(--sv-muted)]">
                        No messages with @{activeFriendMeta?.username} yet. Say hello or share a
                        movie!
                      </p>
                      <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                        {CHAT_STARTERS.map((starter) => (
                          <button
                            key={starter}
                            type="button"
                            onClick={() => {
                              setChatInput(starter);
                              chatInputRef.current?.focus();
                            }}
                            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-2.5 py-1.5 text-[11px] text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                          >
                            {starter}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.senderId === profile.uid;
                      const senderAvatar = isMine
                        ? profile.avatarData
                        : friendAvatars[msg.senderId];
                      const timeStr = formatMessageTime(msg.createdAtMs);
                      return (
                        <div
                          key={msg.id}
                          className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          {!isMine && (
                            <UserAvatar
                              src={senderAvatar}
                              name={msg.senderUsername}
                              size="xs"
                            />
                          )}
                          <div
                            className={`max-w-[82%] rounded-xl border px-3.5 py-2.5 text-xs ${
                              isMine
                                ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] text-[var(--sv-text)]'
                                : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-text)]'
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between gap-3 font-mono text-[10px] text-[var(--sv-muted)]">
                              <span>@{msg.senderUsername}</span>
                              {timeStr && <span className="tabular-nums">{timeStr}</span>}
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                            {msg.sharedMovieUrl && (
                              <div className="mt-2.5 flex items-center justify-between gap-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[var(--sv-accent)]" />
                                  <span className="truncate font-medium text-[var(--sv-text)]">
                                    {msg.sharedMovieTitle || 'Shared Movie'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onWatchSharedMovie(
                                      msg.sharedMovieUrl!,
                                      msg.sharedMovieTitle || 'Shared Movie',
                                      'horizon',
                                    )
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--sv-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
                                >
                                  <Play className="h-3 w-3 fill-current" />
                                  <span>Watch</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>

                {pendingShareMovie && (
                  <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--sv-accent)]/40 bg-[var(--sv-accent-soft)] px-3 py-1.5 text-xs">
                    <span className="truncate text-[var(--sv-text)]">
                      Attaching: <strong>{pendingShareMovie.title}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={onClearPendingShareMovie}
                      className="text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleSendChatMessage}
                  className="flex gap-2 border-t border-[var(--sv-border)] p-3"
                >
                  <input
                    ref={chatInputRef}
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={`Message @${activeFriendMeta?.username || 'friend'}…`}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2 text-xs text-[var(--sv-text)] focus:border-[var(--sv-accent)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sendingChat}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
                  >
                    {sendingChat ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>Send</span>
                  </button>
                </form>
              </>
            )}
          </section>

          {/* Movies Watched by Friends */}
          <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--sv-text)]">
                  Movies Watched by Friends
                </h2>
                <p className="text-xs text-[var(--sv-muted)]">
                  Shows friends who currently have watch sharing turned ON.
                </p>
              </div>
              <button
                type="button"
                disabled={activityLoading}
                onClick={() => void refreshFriendActivity()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${activityLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {activityFeed.length === 0 ? (
              <div className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] p-6 text-center text-xs text-[var(--sv-muted)]">
                {acceptedFriends.length === 0
                  ? 'Add friends to see what movies and series they watch.'
                  : 'No shared friend watches right now (or your friends have Watch Sharing turned OFF).'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {activityFeed.map((item) => (
                  <div
                    key={item.id}
                    className="group flex items-center gap-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] p-3 transition hover:border-[var(--sv-accent)]/60"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onWatchSharedMovie(
                          item.pageUrl,
                          item.title,
                          item.source,
                          item.posterUrl,
                        )
                      }
                      className="relative flex h-20 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)]"
                      title={`Watch ${item.title}`}
                    >
                      {item.posterUrl && !brokenPosters[item.id] ? (
                        <img
                          src={item.posterUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenPosters((prev) => ({ ...prev, [item.id]: true }))
                          }
                          className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <Clapperboard className="h-5 w-5 text-[var(--sv-muted)]" />
                      )}
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                        <Play className="h-4 w-4 fill-current text-white" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-display text-xs font-semibold text-[var(--sv-text)]">
                        {item.title}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-[var(--sv-muted)]">
                        <UserAvatar
                          src={friendAvatars[item.ownerId]}
                          name={item.ownerDisplayName}
                          size="xs"
                        />
                        <span className="truncate">
                          <span className="font-mono text-[var(--sv-accent)]">
                            @{item.ownerUsername}
                          </span>{' '}
                          <span aria-hidden="true">·</span> {item.siteName}{' '}
                          <span aria-hidden="true">·</span>{' '}
                          <span className="font-mono tabular-nums">
                            {formatRelativeActivityTime(item.watchedAtMs)}
                          </span>
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onWatchSharedMovie(
                              item.pageUrl,
                              item.title,
                              item.source,
                              item.posterUrl,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--sv-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          <span>Watch</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToFriendChat(item.ownerId)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                        >
                          <MessageSquare className="h-3 w-3 text-[var(--sv-muted)]" />
                          <span>Chat</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
