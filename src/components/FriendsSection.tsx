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
  ArrowLeft,
  AtSign,
  Camera,
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  Eye,
  EyeOff,
  Film,
  Loader2,
  LogOut,
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Send,
  Sparkles,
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

type MobileTab = 'chat' | 'friends' | 'activity';
type DesktopPanelTab = 'chat' | 'activity';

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
  const [copiedHandle, setCopiedHandle] = useState(false);

  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const [desktopTab, setDesktopTab] = useState<DesktopPanelTab>('chat');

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
      setMobileTab('chat');
      setDesktopTab('chat');
      onClearInitialFriendshipId?.();
    }
  }, [initialFriendshipId, acceptedFriends, onClearInitialFriendshipId]);

  // If a movie share is queued, jump straight into chat
  useEffect(() => {
    if (pendingShareMovie) {
      setMobileTab('chat');
      setDesktopTab('chat');
    }
  }, [pendingShareMovie]);

  // Clear active chat only if the selected friend was removed/unfriended
  useEffect(() => {
    if (selectedFriendshipId && !acceptedFriends.some((f) => f.id === selectedFriendshipId)) {
      setSelectedFriendshipId(null);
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

  const handleCopyHandle = useCallback(async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(profile.username);
      setCopiedHandle(true);
      window.setTimeout(() => setCopiedHandle(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  }, [profile]);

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
      setMobileTab('chat');
      setDesktopTab('chat');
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
    setMobileTab('chat');
    setDesktopTab('chat');
    setTimeout(() => chatInputRef.current?.focus(), 80);
  };

  if (!authReady) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/80 py-20 text-sm text-[var(--sv-muted)] backdrop-blur-md">
        <Loader2 className="mr-2.5 h-4 w-4 animate-spin text-[var(--sv-accent)]" />
        <span>Syncing your circle…</span>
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
  const totalPendingCount = incomingRequests.length + outgoingRequests.length;

  const renderRosterSidebar = () => (
    <div className="space-y-4">
      {/* Add Friend Command Input */}
      <section className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/90 p-4 shadow-sm backdrop-blur-md">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[var(--sv-text)]">
            <UserPlus className="h-4 w-4 text-[var(--sv-accent)]" />
            <span>Add Friend</span>
          </h2>
          <span className="font-mono text-[10px] tracking-wider text-[var(--sv-muted)] uppercase">
            Invite
          </span>
        </div>
        <form onSubmit={handleSendFriendRequest} className="mt-3 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <AtSign className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sv-muted)]" />
            <input
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={friendUsernameInput}
              onChange={(e) => setFriendUsernameInput(e.target.value)}
              placeholder="username"
              className="w-full rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 py-2.5 pr-3 pl-8 font-mono text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 transition focus:border-[var(--sv-accent)] focus:ring-2 focus:ring-[var(--sv-accent)]/20 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={addingFriend}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--sv-accent)] px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] shadow-sm transition hover:bg-[var(--sv-accent-hover)] active:scale-[0.98] disabled:opacity-60"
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
          <div
            className={`mt-2.5 rounded-xl border px-3 py-2 text-xs ${
              friendActionMsg.type === 'ok'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/35 bg-red-500/10 text-red-300'
            }`}
          >
            {friendActionMsg.text}
          </div>
        )}
      </section>

      {/* Pending Requests */}
      {totalPendingCount > 0 && (
        <section className="rounded-2xl border border-[var(--sv-accent)]/30 bg-[var(--sv-surface)]/90 p-4 shadow-sm backdrop-blur-md">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[var(--sv-text)]">
              Requests
            </h2>
            <span className="inline-flex items-center rounded-full bg-[var(--sv-accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--sv-accent)] tabular-nums">
              {totalPendingCount}
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {incomingRequests.map((req) => {
              const friend = getFriendMeta(req);
              return (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar name={friend.displayName} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[var(--sv-text)]">
                        {friend.displayName}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--sv-accent)]">
                        @{friend.username}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleAcceptRequest(req.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
                      title="Accept friend request"
                      aria-label={`Accept ${friend.displayName}`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteFriendship(req.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--sv-border)] text-[var(--sv-muted)] transition hover:border-red-500/40 hover:text-red-400"
                      title="Decline request"
                      aria-label={`Decline ${friend.displayName}`}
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
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--sv-border)]/70 bg-[var(--sv-bg)]/60 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar name={friend.displayName} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-medium text-[var(--sv-text)]">
                        @{friend.username}
                      </div>
                      <div className="text-[11px] text-[var(--sv-muted)]">Awaiting reply</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteFriendship(req.id)}
                    className="rounded-lg border border-[var(--sv-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--sv-muted)] transition hover:border-red-500/40 hover:text-red-400"
                  >
                    Cancel
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Friends Roster */}
      <section className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/90 p-4 shadow-sm backdrop-blur-md">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[var(--sv-text)]">
            <Users className="h-4 w-4 text-[var(--sv-accent)]" />
            <span>Your Circle</span>
          </h2>
          <span className="font-mono text-[11px] text-[var(--sv-muted)] tabular-nums">
            {acceptedFriends.length}
          </span>
        </div>

        {acceptedFriends.length > 3 && (
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sv-muted)]" />
            <input
              type="text"
              value={friendSearch}
              onChange={(e) => setFriendSearch(e.target.value)}
              placeholder="Search circle…"
              className="w-full rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 py-2 pr-3 pl-8 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 transition focus:border-[var(--sv-accent)] focus:outline-none"
            />
          </div>
        )}

        {acceptedFriends.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-[var(--sv-border)] bg-[var(--sv-bg)]/50 p-6 text-center">
            <Users className="mx-auto mb-2 h-6 w-6 text-[var(--sv-muted)]/50" />
            <p className="text-xs text-[var(--sv-muted)]">
              Your circle is empty. Invite a friend by username above to chat and share watches.
            </p>
          </div>
        ) : filteredAcceptedFriends.length === 0 ? (
          <p className="mt-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/60 p-4 text-center text-xs text-[var(--sv-muted)]">
            No friends match &ldquo;{friendSearch}&rdquo;.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {filteredAcceptedFriends.map((f) => {
              const friend = getFriendMeta(f);
              const active = activeFriendship?.id === f.id;
              const confirmingRemove = confirmUnfriendId === f.id;
              return (
                <div
                  key={f.id}
                  className={`group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition ${
                    active
                      ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] shadow-[0_0_20px_-8px_var(--sv-accent)]'
                      : 'border-[var(--sv-border)] bg-[var(--sv-bg)]/70 hover:border-[var(--sv-accent)]/40 hover:bg-[var(--sv-surface-2)]/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFriendshipId(f.id);
                      setConfirmUnfriendId(null);
                      setMobileTab('chat');
                      setDesktopTab('chat');
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div
                      className={`inline-flex shrink-0 items-center justify-center rounded-full p-0.5 transition ${
                        active ? 'ring-2 ring-[var(--sv-accent)]/60' : ''
                      }`}
                    >
                      <UserAvatar
                        src={friendAvatars[friend.uid]}
                        name={friend.displayName}
                        size="sm"
                      />
                    </div>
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
                        className="rounded-lg border border-red-500/50 bg-red-500/15 px-2 py-1 text-[11px] font-semibold text-red-300 transition hover:bg-red-500/25"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUnfriendId(null)}
                        className="rounded-lg border border-[var(--sv-border)] px-2 py-1 text-[11px] text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmUnfriendId(f.id)}
                      className="rounded-lg p-1.5 text-[var(--sv-muted)] opacity-70 transition hover:bg-red-500/10 hover:text-red-400 hover:opacity-100"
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
  );

  const renderChatPanel = () => (
    <section className="flex h-[520px] flex-col overflow-hidden rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/90 shadow-sm backdrop-blur-md">
      {!activeFriendship ? (
        <>
          {/* Friends Chat List Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--sv-border)] bg-[var(--sv-bg)]/50 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--sv-border)] bg-[var(--sv-surface)]">
                <MessageSquare className="h-4 w-4 text-[var(--sv-accent)]" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate font-display text-sm font-semibold text-[var(--sv-text)]">
                  Chats
                </h2>
                <div className="text-[11px] text-[var(--sv-muted)]">
                  Tap a friend to open their chat
                </div>
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1 font-mono text-[10px] text-[var(--sv-muted)] tabular-nums">
              {acceptedFriends.length} {acceptedFriends.length === 1 ? 'friend' : 'friends'}
            </span>
          </div>

          {acceptedFriends.length > 3 && (
            <div className="border-b border-[var(--sv-border)]/70 bg-[var(--sv-bg)]/30 px-3 py-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sv-muted)]" />
                <input
                  type="text"
                  value={friendSearch}
                  onChange={(e) => setFriendSearch(e.target.value)}
                  placeholder="Find a friend…"
                  className="w-full rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] py-2 pr-3 pl-9 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 transition focus:border-[var(--sv-accent)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {pendingShareMovie && (
            <div className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--sv-accent)]/40 bg-[var(--sv-accent-soft)] px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[var(--sv-accent)]" />
                <span className="truncate text-[var(--sv-text)]">
                  Pick a friend to share: <strong>{pendingShareMovie.title}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={onClearPendingShareMovie}
                className="rounded p-0.5 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
                aria-label="Remove attached movie"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {acceptedFriends.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="mb-3 flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/70 shadow-inner">
                <MessageSquare className="h-6 w-6 text-[var(--sv-accent)]/70" />
              </div>
              <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                No friends yet
              </h3>
              <p className="mt-1 max-w-xs text-xs text-[var(--sv-muted)]">
                Add a friend by their username in Circle to start chatting and sharing movies.
              </p>
            </div>
          ) : filteredAcceptedFriends.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-[var(--sv-muted)]">
              No friends match &ldquo;{friendSearch}&rdquo;.
            </div>
          ) : (
            <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
              {filteredAcceptedFriends.map((f) => {
                const friend = getFriendMeta(f);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setSelectedFriendshipId(f.id);
                      setTimeout(() => chatInputRef.current?.focus(), 80);
                    }}
                    className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/70 px-3.5 py-3 text-left transition hover:border-[var(--sv-accent)]/55 hover:bg-[var(--sv-accent-soft)]/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="inline-flex shrink-0 items-center justify-center rounded-full ring-1 ring-[var(--sv-border)] transition group-hover:ring-[var(--sv-accent)]/50">
                        <UserAvatar
                          src={friendAvatars[friend.uid]}
                          name={friend.displayName}
                          size="md"
                        />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-display text-sm font-semibold text-[var(--sv-text)]">
                          {friend.displayName}
                        </div>
                        <div className="truncate font-mono text-[11px] text-[var(--sv-muted)]">
                          @{friend.username}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--sv-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--sv-accent)]" />
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Focused Single-Friend Chat Header with Back Button */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--sv-border)] bg-[var(--sv-bg)]/50 px-3 py-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedFriendshipId(null)}
                aria-label="Back to friends list"
                title="Back to chats"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-accent)]"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="inline-flex shrink-0 items-center justify-center rounded-full ring-2 ring-[var(--sv-accent)]/35">
                <UserAvatar
                  src={activeFriendMeta ? friendAvatars[activeFriendMeta.uid] : undefined}
                  name={activeFriendMeta?.displayName || 'Friend'}
                  size="sm"
                />
              </span>
              <div className="min-w-0">
                <h2 className="truncate font-display text-sm font-semibold text-[var(--sv-text)]">
                  {activeFriendMeta?.displayName}
                </h2>
                <div className="truncate font-mono text-[11px] text-[var(--sv-muted)]">
                  @{activeFriendMeta?.username}
                </div>
              </div>
            </div>

            <span className="shrink-0 rounded-full border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1 font-mono text-[10px] text-[var(--sv-muted)] tabular-nums">
              {messages.length} {messages.length === 1 ? 'msg' : 'msgs'}
            </span>
          </div>

          {/* Message Stream */}
          <div className="relative flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-6 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--sv-accent)]/30 bg-[var(--sv-accent-soft)]">
                  <Sparkles className="h-5 w-5 text-[var(--sv-accent)]" />
                </div>
                <p className="text-xs font-medium text-[var(--sv-text)]">
                  Say hello to @{activeFriendMeta?.username}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--sv-muted)]">
                  Pick a quick starter or drop a movie recommendation below.
                </p>
                <div className="mt-4 flex max-w-md flex-wrap justify-center gap-2">
                  {CHAT_STARTERS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => {
                        setChatInput(starter);
                        chatInputRef.current?.focus();
                      }}
                      className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 px-3 py-1.5 text-[11px] text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] hover:bg-[var(--sv-accent-soft)]"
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
                    className={`flex items-end gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isMine && (
                      <UserAvatar
                        src={senderAvatar}
                        name={msg.senderUsername}
                        size="xs"
                      />
                    )}
                    <div
                      className={`max-w-[82%] px-3.5 py-2.5 text-xs shadow-sm ${
                        isMine
                          ? 'rounded-2xl rounded-br-sm border border-[var(--sv-accent)]/45 bg-[var(--sv-accent-soft)] text-[var(--sv-text)]'
                          : 'rounded-2xl rounded-bl-sm border border-[var(--sv-border)] bg-[var(--sv-bg)]/90 text-[var(--sv-text)]'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 font-mono text-[10px] text-[var(--sv-muted)]">
                        <span>@{msg.senderUsername}</span>
                        {timeStr && <span className="tabular-nums">{timeStr}</span>}
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                      {msg.sharedMovieUrl && (
                        <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/95 px-3 py-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--sv-accent-soft)]">
                              <Clapperboard className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
                            </span>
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
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--sv-accent)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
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
            <div className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--sv-accent)]/40 bg-[var(--sv-accent-soft)] px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[var(--sv-accent)]" />
                <span className="truncate text-[var(--sv-text)]">
                  Sharing: <strong>{pendingShareMovie.title}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={onClearPendingShareMovie}
                className="rounded p-0.5 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
                aria-label="Remove attached movie"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={handleSendChatMessage}
            className="flex items-center gap-2 border-t border-[var(--sv-border)] bg-[var(--sv-bg)]/50 p-3"
          >
            <input
              ref={chatInputRef}
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Message @${activeFriendMeta?.username || 'friend'}…`}
              className="min-w-0 flex-1 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3.5 py-2.5 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 transition focus:border-[var(--sv-accent)] focus:ring-2 focus:ring-[var(--sv-accent)]/20 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingChat}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--sv-accent)] px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] shadow-sm transition hover:bg-[var(--sv-accent-hover)] active:scale-[0.98] disabled:opacity-60"
            >
              {sendingChat ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </>
      )}
    </section>
  );

  const renderActivityPanel = () => (
    <section className="rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/90 p-5 shadow-sm backdrop-blur-md">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[var(--sv-text)]">
            <Film className="h-4 w-4 text-[var(--sv-accent)]" />
            <span>Watched by Friends</span>
          </h2>
          <p className="mt-0.5 text-xs text-[var(--sv-muted)]">
            Movies and series from friends with Watch Sharing turned ON.
          </p>
        </div>
        <button
          type="button"
          disabled={activityLoading}
          onClick={() => void refreshFriendActivity()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 px-3 py-2 text-xs font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${activityLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {activityFeed.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--sv-border)] bg-[var(--sv-bg)]/50 px-6 py-12 text-center">
          <Clapperboard className="mb-2.5 h-7 w-7 text-[var(--sv-muted)]/50" />
          <p className="max-w-sm text-xs text-[var(--sv-muted)]">
            {acceptedFriends.length === 0
              ? 'Add friends to see what movies and series they watch here.'
              : 'No shared friend watches right now (or your friends have Watch Sharing turned OFF).'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {activityFeed.map((item) => (
            <div
              key={item.id}
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/90 transition hover:border-[var(--sv-accent)]/60 hover:shadow-[0_10px_28px_-14px_var(--sv-accent)]"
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
                className="relative aspect-[2/3] w-full overflow-hidden bg-[var(--sv-surface)]"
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
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[var(--sv-surface)]">
                    <Clapperboard className="h-7 w-7 text-[var(--sv-muted)]/50" />
                  </div>
                )}

                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />

                <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex max-w-[85%] items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2 py-0.5 backdrop-blur-md">
                  <UserAvatar
                    src={friendAvatars[item.ownerId]}
                    name={item.ownerDisplayName}
                    size="xs"
                  />
                  <span className="truncate font-mono text-[10px] text-white/90">
                    @{item.ownerUsername}
                  </span>
                </span>

                <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-lg">
                    <Play className="h-5 w-5 translate-x-0.5 fill-current" />
                  </span>
                </span>

                <div className="absolute inset-x-0 bottom-0 p-3 text-left">
                  <div className="line-clamp-2 font-display text-xs font-semibold leading-snug text-white">
                    {item.title}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-white/70">
                    <span className="truncate">{item.siteName}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatRelativeActivityTime(item.watchedAtMs)}
                    </span>
                  </div>
                </div>
              </button>

              <div className="flex gap-1.5 border-t border-[var(--sv-border)]/70 p-2">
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
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--sv-accent)] px-2 py-1.5 text-[11px] font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Watch</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToFriendChat(item.ownerId)}
                  className="inline-flex items-center justify-center rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                  title={`Chat with @${item.ownerUsername}`}
                  aria-label={`Chat with @${item.ownerUsername}`}
                >
                  <MessageSquare className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      {sectionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300"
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

      {/* Futuristic Identity Command Card */}
      <section className="relative overflow-hidden rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/95 p-5 shadow-sm backdrop-blur-md">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[var(--sv-accent)]/12 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-[var(--sv-accent)]/8 blur-3xl"
        />

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowAvatarEditor((v) => !v)}
              className="group relative inline-flex shrink-0 items-center justify-center rounded-full ring-2 ring-[var(--sv-accent)]/40 ring-offset-2 ring-offset-[var(--sv-surface)] transition hover:ring-[var(--sv-accent)] focus-visible:outline-2 focus-visible:outline-[var(--sv-accent)]"
              title="Customize profile picture"
            >
              <UserAvatar src={profile.avatarData} name={profile.displayName} size="lg" />
              <span className="absolute -right-0.5 -bottom-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-[var(--sv-surface)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm transition group-hover:scale-105">
                <Camera className="h-3 w-3" />
              </span>
            </button>

            <div className="min-w-0 space-y-1.5">
              {editingName ? (
                <form
                  onSubmit={(e) => void handleSaveDisplayName(e)}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={displayNameDraft}
                    onChange={(e) => setDisplayNameDraft(e.target.value)}
                    maxLength={BLUEPRINT_LIMITS.displayNameMax}
                    autoFocus
                    className="w-44 rounded-xl border border-[var(--sv-accent)] bg-[var(--sv-bg)] px-3 py-1.5 text-sm font-semibold text-[var(--sv-text)] focus:outline-none sm:w-56"
                    aria-label="Edit display name"
                  />
                  <button
                    type="submit"
                    disabled={savingName}
                    className="rounded-xl bg-[var(--sv-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--sv-accent-fg)] disabled:opacity-60"
                  >
                    {savingName ? 'Saving…' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="rounded-xl border border-[var(--sv-border)] px-2.5 py-1.5 text-xs text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-display text-xl font-bold tracking-tight text-[var(--sv-text)]">
                    {profile.displayName}
                  </h1>
                  <button
                    type="button"
                    onClick={() => {
                      setDisplayNameDraft(profile.displayName);
                      setEditingName(true);
                    }}
                    className="rounded-lg p-1 text-[var(--sv-muted)] transition hover:bg-[var(--sv-bg)] hover:text-[var(--sv-accent)]"
                    title="Edit display name"
                    aria-label="Edit display name"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyHandle()}
                    title="Copy username to share with friends"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--sv-border)] bg-[var(--sv-bg)]/75 px-2.5 py-0.5 font-mono text-[11px] text-[var(--sv-muted)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-text)]"
                  >
                    <span>@{profile.username}</span>
                    {copiedHandle ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3 opacity-70" />
                    )}
                  </button>
                </div>
              )}

              {/* Compact Stats Strip */}
              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--sv-muted)]">
                <span className="font-mono tabular-nums">
                  <strong className="text-[var(--sv-text)]">{acceptedFriends.length}</strong>{' '}
                  {acceptedFriends.length === 1 ? 'friend' : 'friends'}
                </span>
                <span className="text-[var(--sv-border)]" aria-hidden="true">
                  /
                </span>
                <span className="font-mono tabular-nums">
                  <strong
                    className={
                      incomingRequests.length > 0
                        ? 'text-[var(--sv-accent)]'
                        : 'text-[var(--sv-text)]'
                    }
                  >
                    {incomingRequests.length}
                  </strong>{' '}
                  incoming
                </span>
                <span className="text-[var(--sv-border)]" aria-hidden="true">
                  /
                </span>
                <span className="font-mono tabular-nums">
                  <strong className="text-[var(--sv-text)]">{activityFeed.length}</strong> shared
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Privacy Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={profile.shareWatchHistory}
              disabled={sharingToggleBusy}
              onClick={() => void handleToggleShareWatchHistory()}
              className="inline-flex items-center gap-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 px-3.5 py-2 text-left transition hover:border-[var(--sv-accent)] disabled:opacity-60"
            >
              {profile.shareWatchHistory ? (
                <Eye className="h-4 w-4 text-emerald-400" />
              ) : (
                <EyeOff className="h-4 w-4 text-[var(--sv-muted)]" />
              )}
              <div>
                <div className="text-xs font-semibold text-[var(--sv-text)]">Watch Sharing</div>
                <div className="text-[11px] text-[var(--sv-muted)]">
                  {profile.shareWatchHistory ? 'Visible to circle' : 'Private mode'}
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/80 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap text-[var(--sv-muted)] transition hover:border-red-500/40 hover:text-red-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {showAvatarEditor && (
          <div className="relative mt-5 border-t border-[var(--sv-border)] pt-5">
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

      {/* Mobile Segmented Switcher */}
      <div
        role="tablist"
        aria-label="Friends sections"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/90 p-1.5 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'chat'}
          onClick={() => setMobileTab('chat')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
            mobileTab === 'chat'
              ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm'
              : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Chat</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'friends'}
          onClick={() => setMobileTab('friends')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
            mobileTab === 'friends'
              ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm'
              : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>Circle</span>
          {incomingRequests.length > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                mobileTab === 'friends'
                  ? 'bg-black/25 text-current'
                  : 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
              }`}
            >
              {incomingRequests.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === 'activity'}
          onClick={() => setMobileTab('activity')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
            mobileTab === 'activity'
              ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm'
              : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
          }`}
        >
          <Film className="h-3.5 w-3.5" />
          <span>Feed</span>
        </button>
      </div>

      {/* Mobile Content */}
      <div className="lg:hidden">
        {mobileTab === 'friends' && renderRosterSidebar()}
        {mobileTab === 'chat' && renderChatPanel()}
        {mobileTab === 'activity' && renderActivityPanel()}
      </div>

      {/* Desktop Split Cockpit */}
      <div className="hidden grid-cols-12 gap-5 lg:grid">
        <div className="col-span-4">{renderRosterSidebar()}</div>

        <div className="col-span-8 space-y-4">
          <div className="inline-flex rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)]/90 p-1">
            <button
              type="button"
              onClick={() => setDesktopTab('chat')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                desktopTab === 'chat'
                  ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm'
                  : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Direct Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setDesktopTab('activity')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                desktopTab === 'activity'
                  ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm'
                  : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
              }`}
            >
              <Film className="h-3.5 w-3.5" />
              <span>Watched Feed</span>
              {activityFeed.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                    desktopTab === 'activity'
                      ? 'bg-black/25 text-current'
                      : 'bg-[var(--sv-bg)] text-[var(--sv-muted)]'
                  }`}
                >
                  {activityFeed.length}
                </span>
              )}
            </button>
          </div>

          {desktopTab === 'chat' ? renderChatPanel() : renderActivityPanel()}
        </div>
      </div>
    </div>
  );
}
