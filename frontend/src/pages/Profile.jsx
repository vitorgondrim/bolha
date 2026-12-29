// ============================================================
// PÁGINA: PERFIL
// Rota: /profile (perfil próprio) ou /profile/:username (público)
//
// Exibe o perfil completo de um usuário:
//   - Capa e avatar (editáveis se for o próprio perfil)
//   - Bio, estatísticas (seguidores, seguindo, bolhas)
//   - Emblemas (conquistas)
//   - Abas: Ativas, Estouradas, Populares, Recentes
//   - HierarchyIndicator nos cards
//   - Modal de edição de perfil e capa
// ============================================================

import { useCallback, useEffect, useMemo, useState, useRef, useId } from 'react';
import { useLiveBubbles } from '../hooks/useLiveBubbles';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { IS_LEAN_MODE } from '../config/experienceMode';
import { isFeatureAvailable } from '../config/temporaryFeatures';
import useAuth from '../hooks/useAuth';
import useToast from '../hooks/useToast';
import BubbleHUD from '../components/BubbleHUD';
import HierarchyIndicator from '../components/HierarchyIndicator';
import VerifiedBadge from '../components/VerifiedBadge';
import ProfileBadge from '../components/ProfileBadge';
import ProfileMobileSphere from '../components/ProfileMobileSphere';
import ProfileNotesOrb from '../components/ProfileNotesOrb';
import api from '../services/api';
import { Pencil, Wind, Droplets, TrendingUp, Medal, Users, UserRoundCheck, Heart, MessageCircle } from 'lucide-react';
import { getCommonProfileThemeKeys, normalizeProfileTheme } from '../utils/bubbleCategories';
import { PROFILE_THEME_MAX_LENGTH, profileThemeLength, SHORT_PROFILE_THEME_OPTIONS } from '../utils/profileThemes';
import '../styles/profile-sphere.css';
import '../styles/profile-refinements.css';

const TABS = [
  { id: 'soprando', name: 'Ativas' },
  { id: 'estouradas', name: 'Estouradas' },
  { id: 'populares', name: 'Populares' },
  { id: 'recentes', name: 'Recentes' },
];

const BADGE_ICONS = {
  fura_bolha: '💨',
  soprador_lendario: '🫧',
  o_estouro: '💥',
  sobrevivente: '⏱️',
};

const BADGE_GRADIENTS = {
  Ouro: 'from-yellow-500 to-amber-500',
  Prata: 'from-gray-400 to-gray-500',
  Bronze: 'from-amber-600 to-amber-700',
  Neon: 'from-lime-400 to-cyan-400',
};

function ProfileBubbleIcon() {
  const gradient = useId();
  return <svg className="profile-sphere__stat-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <defs><radialGradient id={gradient} cx="30%" cy="20%" r="85%">
      <stop offset="0%" stopColor="#d4f9e9" stopOpacity=".42" />
      <stop offset="48%" stopColor="#83c4ac" stopOpacity=".12" />
      <stop offset="100%" stopColor="#285a4b" stopOpacity=".25" />
    </radialGradient></defs>
    <circle cx="12" cy="12" r="9.5" fill={`url(#${gradient})`} stroke="#b1dfcb" strokeOpacity=".8" strokeWidth="1.2" />
    <path d="M5.8 10a6.8 6.8 0 0 1 6-4.8" fill="none" stroke="#e0fff1" strokeOpacity=".75" strokeWidth="1.3" strokeLinecap="round" />
  </svg>;
}

export default function Profile() {
  const { username } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const openBubble = (bubbleId) => navigate(`/bubble/${bubbleId}`, { state: { backgroundLocation: location } });
  const { user: currentUser, refreshUser } = useAuth();
  const toast = useToast();

  const [profileData, setProfileData] = useState(null);
  const [activeTab, setActiveTab] = useState('soprando');
  const [isFollowing, setIsFollowing] = useState(false);
  const [followUpdating, setFollowUpdating] = useState(false);
  const [blockUpdating, setBlockUpdating] = useState(false);
  const [editProfileModal, setEditProfileModal] = useState(false);
  const [editCoverModal, setEditCoverModal] = useState(false);
  const [bioText, setBioText] = useState('');
  const [usernameText, setUsernameText] = useState('');
  const [displayNameText, setDisplayNameText] = useState('');
  const [featuredSelection, setFeaturedSelection] = useState([]);
  const [commonThemes, setCommonThemes] = useState([]);
  const [customThemeInput, setCustomThemeInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [coverUrlInput, setCoverUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);
  const mobileBadgesRef = useRef(null);
  const desktopThemesRef = useRef(null);
  const coverInputRef = useRef(null);
  const [cachedProfileBubbles, setProfileBubbles] = useState([]);
  const profileBubbles = useLiveBubbles(cachedProfileBubbles);
  const cachedActiveBubbles = useMemo(() => profileData?.activeBubbles || [], [profileData]);
  const activeBubbles = useLiveBubbles(cachedActiveBubbles);
  const [expiredBubbleCount, setExpiredBubbleCount] = useState(null);
  const [loadingBubbles, setLoadingBubbles] = useState(false);
  const [bubblesError, setBubblesError] = useState(null);

      // 🔥 Ref para referência do topo do perfil
  const profileTopRef = useRef(null);

  const isMyProfile = !username || username === currentUser?.username;
  const canChangeUsername = isMyProfile && profileData?.user?.canChangeUsername === true;
  const isProfileVerified = (profileData?.user?.verificationTypes || []).length > 0;
  const hasPaidVerification = (profileData?.user?.verificationTypes || []).includes('purchased');
  const animatedImageNote = isProfileVerified
    ? 'GIFs animados estão liberados para sua conta verificada.'
    : 'GIFs animados são exclusivos de contas verificadas.';
  const profileThemes = Array.isArray(profileData?.user?.commonThemes) ? profileData.user.commonThemes : [];
  const commonThemeKeys = getCommonProfileThemeKeys(
    profileThemes,
    currentUser?.commonThemes || [],
    Boolean(currentUser) && !isMyProfile
  );

  // 🔥 Reset completo ao trocar de perfil: limpa estado anterior e faz scroll ao topo
  useEffect(() => {
    // Limpa dados imediatamente para evitar flash de conteúdo antigo
    setProfileData(null);
    setActiveTab('soprando');
    setProfileBubbles([]);
    setExpiredBubbleCount(null);
    setBubblesError(null);

    const fetchProfile = async () => {
      try {
        const url = isMyProfile ? '/users/me' : `/users/${username}`;
        const res = await api.get(url);
        setProfileData(res.data);
        setBioText(res.data.user?.bio || '');
        setUsernameText(res.data.user?.username || '');
        setCommonThemes(Array.isArray(res.data.user?.commonThemes) ? res.data.user.commonThemes : []);
        setIsFollowing(res.data.user?.isFollowing || false);
        // 🔥 Scroll suave para o topo da página
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        toast.error('Erro ao carregar perfil');
      }
    };
    fetchProfile();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

    const fetchProfileBubbles = useCallback(async () => {
    if (!currentUser || !profileData?.user?._id) return;
    setLoadingBubbles(true);
    setBubblesError(null);
    try {
      const res = await api.get(`/bubbles/user/${profileData.user._id}?limit=100`);
      setProfileBubbles(res.data.bubbles || []);
      setExpiredBubbleCount(Number.isInteger(res.data.expiredCount) ? res.data.expiredCount : null);
    } catch {
      toast.error('Não foi possível carregar as bolhas do perfil.');
      setBubblesError('Não foi possível carregar as bolhas do perfil.');
    } finally {
      setLoadingBubbles(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileData?.user?._id, currentUser]);

  useEffect(() => { fetchProfileBubbles(); }, [fetchProfileBubbles]);

  const popularBubbles = useMemo(() => {
    return [...profileBubbles].sort((a, b) => (b.likes?.length || 0) - (a.likes?.length || 0)).slice(0, 10);
  }, [profileBubbles]);

  const recentBubbles = useMemo(() => {
    return [...profileBubbles].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [profileBubbles]);

    // Média de oxigênio das bolhas ativas — default 0 até dados carregarem


  const handleFollowToggle = async () => {
    const targetUserId = profileData?.user?._id;
    if (!targetUserId || followUpdating) return;
    setFollowUpdating(true);
    try {
      const response = await api.post(`/users/follow/${targetUserId}`);
      const nextIsFollowing = Boolean(response.data?.isFollowing);
      const followerCount = response.data?.followerCount;
      setIsFollowing(nextIsFollowing);
      setProfileData((prev) => {
        if (!prev?.user || prev.user._id !== targetUserId) return prev;
        return {
          ...prev,
          user: {
            ...prev.user,
            followerCount: Number.isFinite(followerCount) ? followerCount : prev.user.followerCount || 0,
          },
        };
      });
    } catch {
      toast.error('Erro ao seguir/deixar de seguir');
    } finally {
      setFollowUpdating(false);
    }
  };

  const handleBlockToggle = async () => {
    const targetUserId = profileData?.user?._id;
    if (!targetUserId || blockUpdating) return;
    setBlockUpdating(true);
    try {
      const request = profileData.user.isBlocked
        ? api.delete(`/users/block/${targetUserId}`)
        : api.post(`/users/block/${targetUserId}`);
      const response = await request;
      setProfileData((prev) => ({
        ...prev,
        user: { ...prev.user, isBlocked: Boolean(response.data?.isBlocked) },
      }));
      toast.success(response.data?.isBlocked ? 'Perfil ocultado do seu feed.' : 'Perfil voltou ao seu feed.');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Não foi possível atualizar o bloqueio.');
    } finally {
      setBlockUpdating(false);
    }
  };

  const handleSaveProfile = async () => {
    if (![0, 3, 4].includes(commonThemes.length)) {
      toast.error('Escolha nenhum tema ou selecione 3 ou 4 temas.');
      return;
    }
    const nextUsername = usernameText.trim().toLowerCase();
    const changingUsername = canChangeUsername && nextUsername !== profileData?.user?.username;
    if (changingUsername && !window.confirm('Você só pode trocar seu @nick uma vez. Deseja continuar?')) {
      return;
    }
    setSavingProfile(true);
    try {
      const changes = { bio: bioText };
      if (displayNameText.trim() !== (profileData?.user?.displayName || '')) changes.displayName = displayNameText.trim();
      const currentSelection = Array.isArray(profileData?.user?.featuredBadges)
        ? profileData.user.featuredBadges.filter(id => (profileData.badges || []).some(b => b.id === id && b.tier !== 'Bloqueado'))
        : (profileData?.badges || []).filter(b => b.tier !== 'Bloqueado').slice(0, 3).map(b => b.id);
      if (JSON.stringify(featuredSelection) !== JSON.stringify(currentSelection)) changes.featuredBadges = featuredSelection;
      if (JSON.stringify(commonThemes) !== JSON.stringify(profileThemes)) changes.commonThemes = commonThemes;
      if (changingUsername) changes.username = nextUsername;
      const res = await api.patch('/users/update', changes);
      const savedThemes = Array.isArray(res.data.user?.commonThemes) ? res.data.user.commonThemes : commonThemes;
      const savedUsername = res.data.user?.username || profileData?.user?.username;
      setUsernameText(savedUsername);
      setProfileData((prev) => ({ ...prev, user: { ...prev.user, ...res.data.user, username: savedUsername, commonThemes: savedThemes } }));
      setEditProfileModal(false);
      const updatedUser = { ...currentUser, ...res.data.user, username: savedUsername, commonThemes: savedThemes };
      localStorage.setItem('@Bolha:user', JSON.stringify(updatedUser));
      if (refreshUser) await refreshUser();
      if (changingUsername && username) navigate(`/profile/${savedUsername}`, { replace: true });
    } catch (error) {
      toast.error(error.response?.data?.message || 'Erro ao atualizar perfil');
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleProfileTheme = (theme) => {
    const themeKey = normalizeProfileTheme(theme);
    const existingIndex = commonThemes.findIndex((selected) => normalizeProfileTheme(selected) === themeKey);
    if (existingIndex >= 0) {
      setCommonThemes(commonThemes.filter((_, index) => index !== existingIndex));
      return;
    }
    if (commonThemes.length >= 4) {
      toast.error('Você pode escolher no máximo 4 temas.');
      return;
    }
    setCommonThemes([...commonThemes, theme]);
  };

  const addCustomTheme = () => {
    const theme = customThemeInput.trim().replace(/\s+/g, ' ');
    if (profileThemeLength(theme) < 2 || profileThemeLength(theme) > PROFILE_THEME_MAX_LENGTH || !/^[\p{L}\p{N}][\p{L}\p{N}\s&+.'’-]+$/u.test(theme) || !/\p{L}/u.test(theme)) {
      toast.error('Digite um tema de 2 a 15 caracteres.');
      return;
    }
    if (commonThemes.some((selected) => normalizeProfileTheme(selected) === normalizeProfileTheme(theme))) {
      toast.error('Esse tema já foi escolhido.');
      return;
    }
    if (commonThemes.length >= 4) {
      toast.error('Você pode escolher no máximo 4 temas.');
      return;
    }
    setCommonThemes([...commonThemes, theme]);
    setCustomThemeInput('');
  };

  const handleAvatarUpload = async (e) => {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    if (!isProfileVerified && (file.type === 'image/gif' || /\.gif$/i.test(file.name))) {
      toast.error('GIFs animados no perfil são exclusivos de contas verificadas.');
      input.value = '';
      return;
    }
    const formData = new FormData();
    formData.append('avatar', file);
    setUploading(true);
    try {
      const res = await api.patch('/upload/avatar', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      const updatedUser = { ...currentUser, avatarUrl: res.data.avatarUrl };
      localStorage.setItem('@Bolha:user', JSON.stringify(updatedUser));
      setProfileData((prev) => ({ ...prev, user: { ...prev.user, avatarUrl: res.data.avatarUrl } }));
      if (refreshUser) await refreshUser();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Erro ao fazer upload');
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const handleCoverUpload = async (e) => {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    if (!isProfileVerified && (file.type === 'image/gif' || /\.gif$/i.test(file.name))) {
      toast.error('GIFs animados na capa são exclusivos de contas verificadas.');
      input.value = '';
      return;
    }
    const formData = new FormData();
    formData.append('cover', file);
    setUploading(true);
    try {
      const res = await api.patch('/upload/cover', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      setProfileData((prev) => ({ ...prev, user: { ...prev.user, coverUrl: res.data.coverUrl } }));
      setEditCoverModal(false);
      if (refreshUser) await refreshUser();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Erro ao fazer upload');
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const handleCoverUrlSave = async () => {
    if (!coverUrlInput.trim()) return;
    setUploading(true);
    try {
      const res = await api.patch('/upload/cover-url', { coverUrl: coverUrlInput.trim() });
      setProfileData((prev) => ({ ...prev, user: { ...prev.user, coverUrl: res.data.coverUrl } }));
      setEditCoverModal(false);
      setCoverUrlInput('');
      if (refreshUser) await refreshUser();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Erro ao salvar capa');
    } finally {
      setUploading(false);
    }
  };

  const getScore = (bubble) => (bubble.likes?.length || 0) + (bubble.commentsCount ?? bubble.comments?.length ?? 0) * 3 + (bubble.sopros?.length || 0) * 4 - (bubble.dislikes?.length || 0) * 2;

  if (!profileData) {
    return (
      <BubbleHUD mapNavigation>
        <div className="flex items-center justify-center h-screen text-[#a78bfa] animate-pulse">🫧 Carregando...</div>
      </BubbleHUD>
    );
  }

        const { user, badges } = profileData;
  const visibleBadges = (badges || []).filter((badge) => badge.tier !== 'Bloqueado');
  const featuredBadges = Array.isArray(user.featuredBadges)
    ? user.featuredBadges.map(id => visibleBadges.find(badge => badge.id === id)).filter(Boolean)
    : visibleBadges.slice(0, 3);
  const coverImage = user?.coverUrl || null;
  const avatarImage = user?.avatarUrl || null;
  const displayName = typeof user?.displayName === 'string' && user.displayName.trim() ? user.displayName.trim() : user.username;
  const shortDesktopThemes = profileThemes.filter(theme => profileThemeLength(theme) <= PROFILE_THEME_MAX_LENGTH).slice(0, 4);
  const hasMoreDesktopThemes = profileThemes.length > shortDesktopThemes.length;
  const openEditor = () => {
    setBioText(user.bio || ''); setUsernameText(user.username || ''); setDisplayNameText(user.displayName || '');
    setFeaturedSelection(featuredBadges.map(badge => badge.id));
    setCommonThemes(profileThemes); setCustomThemeInput(''); setEditProfileModal(true);
  };
  const received = user.receivedInteractions;

    return (
    <BubbleHUD mapNavigation>
      <div ref={profileTopRef} className="profile-page mx-auto w-full max-w-5xl pb-32 space-y-6">
        <ProfileMobileSphere user={user} displayName={displayName} themes={profileThemes} badges={featuredBadges} allBadges={visibleBadges} BubbleIcon={ProfileBubbleIcon}
          isMyProfile={isMyProfile} onEdit={openEditor} onFollow={handleFollowToggle} onBlock={handleBlockToggle}
          followUpdating={followUpdating} blockUpdating={blockUpdating} isFollowing={isFollowing} isVisitor={!currentUser} />
        <section className="profile-sphere" aria-label="Perfil">
          <ProfileNotesOrb username={user.username} />
          <div className="profile-sphere__film" aria-hidden="true">
            {coverImage && <img src={coverImage} alt="" className="profile-sphere__cover" />}
          </div>
          <div className="profile-sphere__identity">
            <div className="profile-sphere__avatar">
              {avatarImage ? <img src={avatarImage} alt={user.username} /> : <span>{(user.username?.charAt(0) || '?').toUpperCase()}</span>}
            </div>
            <div className="profile-sphere__names">
              <span className="profile-sphere__display-name">{displayName}</span>
              <h1>@{user.username} <VerifiedBadge verificationTypes={user.verificationTypes} compact /></h1>
            </div>
          </div>
          <div className="profile-sphere__details">
            {user.bio && <p className="profile-sphere__bio">{user.bio}</p>}
            <div className="profile-sphere__received" aria-label="Interações recebidas">
              {[[Heart, 'Curtidas recebidas', 'likes'], [Wind, 'Sopros recebidos', 'sopros'], [MessageCircle, 'Comentários recebidos', 'comments']].map(([Icon, label, key]) => {
                const count = received?.[key];
                const description = Number.isFinite(count) ? `${label}: ${count} desde a ativação do histórico` : `${label}: histórico indisponível`;
                return <span key={label} role="img" aria-label={description} title={description}><Icon size={17} aria-hidden="true" /><span aria-hidden="true">{Number.isFinite(count) ? count : '—'}</span></span>;
              })}
            </div>
            <div className="profile-sphere__cluster">
            <div className="profile-sphere__interests">
            <span className="profile-sphere__mobile-label">Temas</span>
            {profileThemes.length > 0 && <div className="profile-sphere__themes" aria-label="Temas escolhidos">
              {profileThemes.map((theme, index) => <span key={`${normalizeProfileTheme(theme)}-${index}`} title={theme}>
                <span className="profile-sphere__theme-name" aria-label={theme}>{theme}</span>{commonThemeKeys.has(normalizeProfileTheme(theme)) && <small> · Em comum</small>}
              </span>)}
            </div>}
            {!profileThemes.length && <span className="profile-sphere__mobile-label">Nenhum tema</span>}
            <div className="profile-sphere__desktop-themes" aria-label="Temas escolhidos">
              {shortDesktopThemes.map((theme, index) => <span key={`${theme}-${index}`}>{theme}</span>)}
              {hasMoreDesktopThemes && <button type="button" onClick={() => desktopThemesRef.current?.showModal()}>Ver todos ({profileThemes.length})</button>}
              <dialog ref={desktopThemesRef} aria-label="Todos os temas">
                <h2>Temas de interesse</h2><ul>{profileThemes.map((theme, index) => <li key={`${theme}-${index}`}>{theme}</li>)}</ul>
                <button type="button" onClick={() => desktopThemesRef.current?.close()}>Fechar</button>
              </dialog>
            </div>
            <p className="profile-sphere__mobile-since">Membro desde {new Date(user.createdAt).toLocaleDateString('pt-BR')}</p>
            </div>
            <div className="profile-sphere__stats">
              {[[ 'Seguidores', user.followerCount || 0, Users ], [ 'Seguindo', user.followingCount || 0, UserRoundCheck ], [ 'Bolhas', user.bubblesCreated || 0, ProfileBubbleIcon ]].map(([label, count, Icon]) =>
                <div key={label}><Icon className="profile-sphere__stat-icon" size={15} aria-hidden="true" /><strong>{count}</strong><span>{label}</span></div>)}
            </div>
            <p className="profile-sphere__since">Membro desde {new Date(user.createdAt).toLocaleDateString('pt-BR')}</p>
            <div className="profile-sphere__actions">
              {isMyProfile ? <button type="button" onClick={openEditor}><Pencil size={15} aria-hidden="true" /> Editar perfil</button> : currentUser && <>
                <button type="button" onClick={handleFollowToggle} disabled={followUpdating}>{followUpdating ? 'Atualizando...' : isFollowing ? 'Seguindo' : 'Seguir'}</button>
                <button type="button" onClick={handleBlockToggle} disabled={blockUpdating}>{blockUpdating ? 'Atualizando...' : user.isBlocked ? 'Mostrar no feed' : 'Ocultar do feed'}</button>
              </>}
            </div>
            {visibleBadges.length > 0 && <div className="profile-sphere__badges" aria-label="Conquistas">
              <span className="profile-sphere__badges-label"><Medal size={15} aria-hidden="true" /> Conquistas</span>
              <div>{visibleBadges.map(badge => <span key={badge.id} title={`${badge.name} (${badge.tier})`}>
                {BADGE_ICONS[badge.id] || '🏅'} {badge.name} · {badge.tier}
              </span>)}</div>
            </div>}
            {visibleBadges.length > 0 && <div className="profile-sphere__mobile-badges">
              <button className="profile-sphere__badges-trigger" type="button" onClick={() => mobileBadgesRef.current?.showModal()}><Medal size={20} aria-hidden="true" /> Conquistas <small>{visibleBadges.length}</small></button>
              <div className="profile-sphere__badge-symbols">
                {featuredBadges.map(badge => <ProfileBadge key={badge.id} badge={badge} />)}
              </div>
              <dialog ref={mobileBadgesRef} aria-label="Conquistas">
                <h2>Conquistas</h2>
                <ul>{visibleBadges.map(badge => <li key={badge.id}>{BADGE_ICONS[badge.id] || '🏅'} {badge.name} · {badge.tier}</li>)}</ul>
                <button type="button" onClick={() => mobileBadgesRef.current?.close()}>Fechar</button>
              </dialog>
            </div>}
            </div>
          </div>
        </section>
        {/* CARD DO PERFIL */}
        <section className="profile-hero overflow-hidden rounded-3xl border border-[#314138] bg-[#151e19]">
          <div
            className="profile-hero__cover relative h-36 bg-cover bg-center sm:h-48"
            style={coverImage ? { backgroundImage: `url(${coverImage})` } : undefined}
          >
            <div className="absolute inset-0 bg-gradient-to-t from-[#151e19] via-transparent to-black/10" />
          </div>
          {isMyProfile && <input ref={fileInputRef} type="file" accept={isProfileVerified ? 'image/*' : 'image/jpeg,image/png,image/webp'} onChange={handleAvatarUpload} className="hidden" disabled={uploading} />}

          <div className="profile-hero__body relative px-5 pb-5 sm:px-7">
            <div className={`profile-hero__avatar relative -mt-12 mb-3 h-24 w-24 shrink-0 rounded-full border-4 bg-[#24332b] sm:-mt-14 sm:h-28 sm:w-28 ${hasPaidVerification ? 'border-[#151e19] ring-2 ring-[#91b49d]/60 shadow-[0_0_22px_rgba(145,180,157,0.22)]' : 'border-[#151e19]'}`}>
              {avatarImage ? (
                <img src={avatarImage} alt={user.username} className="h-full w-full rounded-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center rounded-full bg-[#24332b] text-3xl font-bold text-[#d9e7dc]">
                  {(user?.username?.charAt(0) || '?').toUpperCase()}
                </div>
              )}
            </div>

            <div className="profile-hero__content flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="break-all text-2xl font-bold tracking-tight text-[#edf2ed]">@{user.username}</h1>
                  <VerifiedBadge verificationTypes={user.verificationTypes} compact />
                </div>
                <p className="mt-2 max-w-2xl whitespace-pre-wrap break-words text-sm leading-6 text-[#a3b1a8]">
                  {user.bio || (isMyProfile ? 'Conte um pouco sobre você.' : 'Este perfil ainda não tem uma apresentação.')}
                </p>
                {profileThemes.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Temas escolhidos">
                    <span className="mr-1 text-xs font-medium text-[#89978e]">Temas</span>
                    {profileThemes.map((theme, index) => {
                      const isCommonTheme = commonThemeKeys.has(normalizeProfileTheme(theme));
                      return (
                        <span
                          key={`${normalizeProfileTheme(theme)}-${index}`}
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${isCommonTheme ? 'border-[#89b9a0]/50 bg-[#294334] text-[#d6f0df]' : 'border-[#35463b] bg-[#1c2921] text-[#b6c7ba]'}`}
                        >
                          {theme}
                          {isCommonTheme && <span className="rounded-full bg-[#89b9a0]/15 px-2 py-0.5 text-[10px] font-semibold">Em comum</span>}
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
                  {[
                    ['Seguidores', user.followerCount || 0],
                    ['Seguindo', user.followingCount || 0],
                    ['Bolhas', user.bubblesCreated || 0],
                  ].map(([label, count]) => (
                    <div key={label} className="flex items-baseline gap-1.5">
                      <span className="text-base font-bold text-[#e7eee8]">{count}</span>
                      <span className="text-xs text-[#89978e]">{label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="profile-hero__actions flex flex-wrap items-center gap-2 sm:justify-end">
                {isMyProfile ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setBioText(user.bio || '');
                        setCommonThemes(profileThemes);
                        setCustomThemeInput('');
                        setEditProfileModal(true);
                      }}
                      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#43564a] bg-[#202c25] px-4 text-sm font-semibold text-[#dfe8e0] transition hover:bg-[#2a392f]"
                    >
                      <Pencil size={14} aria-hidden="true" /> Editar perfil
                    </button>
                    {!IS_LEAN_MODE && <button
                      type="button"
                      disabled={!isFeatureAvailable('wallet')}
                      title={!isFeatureAvailable('wallet') ? 'Indisponível por enquanto' : undefined}
                      onClick={() => { if (isFeatureAvailable('wallet')) navigate('/wallet?section=verification'); }}
                      className="min-h-10 rounded-full border border-[#43564a] px-4 text-sm font-medium text-[#a9c4b0] transition hover:bg-[#202c25]"
                    >
                      Verificação e selos
                    </button>}
                  </>
                ) : (
                  <>
                    <button
                      onClick={handleFollowToggle}
                      disabled={followUpdating}
                      className={`min-h-10 rounded-full px-5 text-sm font-semibold transition disabled:cursor-wait disabled:opacity-60 ${isFollowing ? 'border border-[#43564a] bg-[#202c25] text-[#dfe8e0]' : 'bg-[#789985] text-[#101715] hover:bg-[#a7c8b7]'}`}
                    >
                      {followUpdating ? 'Atualizando...' : isFollowing ? 'Seguindo' : 'Seguir'}
                    </button>
                    <button
                      type="button"
                      onClick={handleBlockToggle}
                      disabled={blockUpdating}
                      className="min-h-10 rounded-full border border-rose-400/20 bg-rose-500/10 px-4 text-sm font-semibold text-rose-200 hover:bg-rose-500/20 disabled:cursor-wait disabled:opacity-60"
                    >
                      {blockUpdating ? 'Atualizando...' : user.isBlocked ? 'Mostrar no feed' : 'Ocultar do feed'}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="mt-6 border-t border-[#2e3a33] pt-4 text-xs text-[#75847b]">
              Membro desde {new Date(user.createdAt).toLocaleDateString('pt-BR')}
            </div>
          </div>
        </section>

        <section className="profile-conversations space-y-4">

        {bubblesError && (
          <div className="mt-4 rounded-2xl bg-rose-950/80 border border-rose-600/20 px-4 py-3 text-sm text-rose-200">{bubblesError}</div>
        )}

        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#e7eee8]">Conversas</h2>
            <span className="text-xs text-[#75847b]">{profileBubbles.length} no total</span>
          </div>
          <div className="profile-tabs flex gap-1 overflow-x-auto rounded-xl border border-[#2e3a33] bg-[#101715]/70 p-1">
            {TABS.map((tab) => {
              const count = tab.id === 'soprando' ? activeBubbles?.length || 0 : tab.id === 'estouradas' ? expiredBubbleCount : tab.id === 'populares' ? popularBubbles.length : recentBubbles.length;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 min-w-fit flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${activeTab === tab.id ? 'bg-[#293a30] text-[#e1ece3]' : 'text-[#89978e] hover:text-[#dce6dd]'}`}
                >
                  <span className="truncate">{tab.name}</span>
                  {count > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${activeTab === tab.id ? 'bg-white/10 text-[#dce6dd]' : 'bg-[#202a25] text-[#89978e]'}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

                {/* CONTEÚDO DAS ABAS — min-h evita "pulo" ao trocar entre abas vazias */}
        <div className="min-h-[200px] space-y-3">
          {/* Aba: Ativas */}
          {activeTab === 'soprando' && (activeBubbles?.length > 0 ? (
            activeBubbles.map((bubble) => (
              <HierarchyIndicator key={bubble._id} depthLevel={bubble.depthLevel || 0} isOrphan={bubble.isOrphan} promotedFromChild={bubble.promotedFromChild}>
                <div
                  onClick={() => openBubble(bubble._id)}
                  className="rounded-2xl border border-[#314138] bg-[#151e19] p-4 transition-colors hover:border-[#789985]/50 cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-2">
                    {bubble.title && <h4 className="text-white font-bold text-sm group-hover:text-[#a78bfa] transition line-clamp-1">{bubble.title}</h4>}
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-[#60a5fa] animate-pulse">⚡ ATIVA</span>
                      {getScore(bubble) >= 8 && !bubble.hasLeaked && <span className="text-[9px] text-rose-400 animate-pulse">🔥 QUENTE</span>}
                    </div>
                  </div>
                  <p className="text-slate-400 text-sm line-clamp-2">{bubble.content}</p>
                  <div className="mt-2 flex justify-between items-center text-[10px] text-slate-500">
                    <span>❤️ {bubble.likes?.length || 0} · 💬 {bubble.commentsCount ?? bubble.comments?.length ?? 0} · 🫧 {bubble.sopros?.length || 0}</span>
                    <span>Expira {new Date(bubble.expiresAt).toLocaleTimeString()}</span>
                  </div>
                </div>
              </HierarchyIndicator>
            ))
          ) : (
            <div className="text-center py-12 text-slate-500 rounded-2xl bg-slate-900/30">
              <div className="text-4xl mb-2">🌪️</div>
              <p className="text-sm">Nenhuma bolha ativa</p>
              <p className="text-xs mt-1">Sopre uma nova bolha para aparecer aqui!</p>
            </div>
          ))}

          {/* Aba: Estouradas */}
          {activeTab === 'estouradas' && (loadingBubbles ? (
            <div className="text-center py-12 text-slate-500 animate-pulse">⏳ Carregando...</div>
          ) : expiredBubbleCount === null ? (
            <div role="status" className="text-center py-12 text-slate-500 rounded-2xl bg-slate-900/30">
              <p className="text-sm">Não foi possível consultar as bolhas estouradas.</p>
            </div>
          ) : expiredBubbleCount === 0 ? (
            <div className="text-center py-12 text-slate-500 rounded-2xl bg-slate-900/30">
              <div className="text-4xl mb-2">💤</div>
              <p className="text-sm">Nenhuma bolha estourada</p>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#2e3a33] bg-[#121a16] px-5 py-6 text-center text-sm text-[#a3b1a8]">
              {expiredBubbleCount} {expiredBubbleCount === 1 ? 'bolha estourada' : 'bolhas estouradas'}
            </div>
          ))}

          {/* Aba: Populares */}
          {activeTab === 'populares' && (loadingBubbles ? (
            <div className="text-center py-12 text-slate-500 animate-pulse">⏳ Carregando...</div>
          ) : popularBubbles.length === 0 ? (
            <div className="text-center py-12 text-slate-500 rounded-2xl bg-slate-900/30">
              <div className="text-4xl mb-2">⭐</div>
              <p className="text-sm">Nenhuma bolha popular ainda</p>
              <p className="text-xs mt-1">Receba curtidas para aparecer aqui!</p>
            </div>
          ) : (
            popularBubbles.map((bubble, idx) => (
              <HierarchyIndicator key={bubble._id} depthLevel={bubble.depthLevel || 0} isOrphan={bubble.isOrphan} promotedFromChild={bubble.promotedFromChild}>
                <div onClick={() => openBubble(bubble._id)} className="rounded-2xl border border-[#314138] bg-[#151e19] p-4 transition-colors hover:border-[#789985]/50 cursor-pointer group">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '⭐'}</span>
                      {bubble.title && <h4 className="text-white font-medium text-sm">{bubble.title}</h4>}
                    </div>
                    <span className="text-[10px] text-yellow-400">❤️ {bubble.likes?.length || 0}</span>
                  </div>
                  <p className="text-slate-400 text-sm line-clamp-2">{bubble.content}</p>
                </div>
              </HierarchyIndicator>
            ))
          ))}

          {/* Aba: Recentes */}
          {activeTab === 'recentes' && (loadingBubbles ? (
            <div className="text-center py-12 text-slate-500 animate-pulse">⏳ Carregando...</div>
          ) : recentBubbles.length === 0 ? (
            <div className="text-center py-12 text-slate-500 rounded-2xl bg-slate-900/30">
              <div className="text-4xl mb-2">📭</div>
              <p className="text-sm">Nenhuma bolha criada ainda</p>
              <p className="text-xs mt-1">Crie sua primeira bolha!</p>
            </div>
          ) : (
            recentBubbles.slice(0, 10).map((bubble, idx) => (
              <div key={bubble._id} onClick={() => openBubble(bubble._id)} className="rounded-2xl border border-[#314138] bg-[#151e19] p-4 transition-colors hover:border-[#789985]/50 cursor-pointer group">
                <div className="flex items-center justify-between mb-2">
                  {bubble.title && <h4 className="text-white font-medium text-sm line-clamp-1">{bubble.title}</h4>}
                  <span className="text-[10px] text-[#60a5fa]">#{idx + 1}</span>
                </div>
                <p className="text-slate-400 text-sm line-clamp-2">{bubble.content}</p>
                <div className="mt-2 text-[10px] text-slate-500">{new Date(bubble.createdAt).toLocaleDateString()}</div>
              </div>
            ))
          ))}
        </div>
        </section>

        <section className="profile-activity overflow-hidden rounded-2xl border border-[#2e3a33] bg-[#151e19]">
          <h2 className="border-b border-[#2e3a33] px-4 py-3 text-xs font-semibold text-[#a3b1a8] sm:px-5">Atividade</h2>
          <div className="grid grid-cols-3 divide-x divide-[#2e3a33]">
            {[
              { Icon: TrendingUp, value: user.leaksCount || 0, label: 'Vazamentos', tooltip: 'Bolhas que viralizaram' },
              { Icon: Wind, value: user.soprosGiven || 0, label: 'Sopros dados', tooltip: 'Sopros que você deu' },
              { Icon: Droplets, value: user.timesLeaked || 0, label: 'Bolhas vazadas', tooltip: 'Suas bolhas que alcançaram outras conversas' },
            ].map((stat) => (
              <div key={stat.label} title={stat.tooltip} className="flex min-w-0 items-center justify-center gap-2 px-2 py-3 text-center sm:gap-3 sm:py-4">
                <stat.Icon size={16} className="hidden shrink-0 text-[#91b49d] sm:block" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-base font-bold leading-tight text-[#e7eee8]">{stat.value}</div>
                  <div className="mt-1 truncate text-[10px] text-[#89978e] sm:text-xs">{stat.label}</div>
                </div>
              </div>
            ))}
          </div>
          {visibleBadges.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#2e3a33] px-4 py-3 sm:px-5">
              <span className="mr-1 flex items-center gap-1.5 text-[10px] font-semibold text-[#89978e]"><Medal size={14} aria-hidden="true" /> Conquistas</span>
              {visibleBadges.map((badge) => {
                const badgeIcon = BADGE_ICONS[badge.id] || '🏅';
                const badgeGradient = BADGE_GRADIENTS[badge.tier] || 'from-slate-600 to-slate-700';
                return (
                  <span key={badge.id} title={`${badge.name} (${badge.tier})`} className={`grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br ${badgeGradient} text-xs`}>
                    {badgeIcon}
                  </span>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* MODAL: EDITAR PERFIL */}
      {editProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl bg-slate-900/95 border border-slate-700 p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-4">✏️ Editar perfil</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1">🖼️ Capa</label>
                <button onClick={() => { setEditProfileModal(false); setEditCoverModal(true); }} className="w-full py-2 rounded-xl bg-slate-800/80 text-[#60a5fa] text-sm hover:bg-slate-700 transition">Alterar capa</button>
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1">📷 Foto de perfil</label>
                <button onClick={() => fileInputRef.current?.click()} className="w-full py-2 rounded-xl bg-slate-800/80 text-[#60a5fa] text-sm hover:bg-slate-700 transition">Alterar foto</button>
                <p className="mt-1 text-[10px] text-slate-500">{animatedImageNote}</p>
              </div>
              {canChangeUsername && (
                <div>
                  <label htmlFor="profile-username" className="block text-xs uppercase tracking-wider text-slate-400 mb-1">👤 Nome de usuário</label>
                  <input id="profile-username" type="text" autoComplete="username" value={usernameText} onChange={(event) => setUsernameText(event.target.value)} maxLength={20} className="w-full rounded-xl bg-slate-800/80 border border-slate-700 px-4 py-2 text-white text-sm outline-none focus:border-[#7c3aed]" />
                  <p className="text-[10px] text-amber-300 mt-1">Você só pode trocar seu @nick uma vez.</p>
                </div>
              )}
              <div>
                <label htmlFor="profile-display-name" className="block text-xs uppercase tracking-wider text-slate-400 mb-1">Nome de exibição</label>
                <input id="profile-display-name" value={displayNameText} autoComplete="name" placeholder="Como quer ser chamado?"
                  onChange={event => { if (Array.from(event.target.value).length <= 40) setDisplayNameText(event.target.value); }}
                  className="w-full rounded-xl bg-slate-800/80 border border-slate-700 px-4 py-2 text-white text-sm outline-none focus:border-[#7c3aed]" />
                <p className="text-xs text-slate-400 mt-1">Até 40 caracteres. Se vazio, aparece seu @usuário.</p>
              </div>
              <div>
                <label className="block text-xs uppercase tracking-wider text-slate-400 mb-1">📝 Bio</label>
                <textarea value={bioText} onChange={(e) => setBioText(e.target.value.slice(0, 150))} maxLength={150} rows={3} placeholder="Conte algo sobre você..." className="w-full rounded-xl bg-slate-800/80 border border-slate-700 px-4 py-2 text-white text-sm placeholder-slate-500 outline-none focus:border-[#7c3aed] resize-none" />
                <div className="text-right text-[10px] text-slate-500 mt-1">{bioText.length}/150</div>
              </div>
              <fieldset className="space-y-3 rounded-2xl border border-slate-700 p-4">
                <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-300">Temas em comum</legend>
                <p className="text-xs leading-5 text-slate-400">Escolha 3 ou 4 temas, ou deixe vazio. As sugestões são categorias do Bolha; você também pode escrever um tema específico.</p>
                <div className="flex flex-wrap gap-2">
                  {SHORT_PROFILE_THEME_OPTIONS.map((theme) => {
                    const selected = commonThemes.some((item) => normalizeProfileTheme(item) === normalizeProfileTheme(theme));
                    return (
                      <button
                        key={theme}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleProfileTheme(theme)}
                        className={`rounded-full border px-3 py-1.5 text-xs transition ${selected ? 'border-[#89b9a0] bg-[#294334] text-[#e0f2e5]' : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-500'}`}
                      >
                        {theme}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customThemeInput}
                    onChange={(event) => {
                      if (profileThemeLength(event.target.value) <= PROFILE_THEME_MAX_LENGTH) setCustomThemeInput(event.target.value);
                      else toast.error('O tema pode ter até 15 caracteres.');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        addCustomTheme();
                      }
                    }}
                    maxLength={30}
                    placeholder="Outro tema, por exemplo Habbo"
                    aria-label="Adicionar tema personalizado"
                    title="Até 15 caracteres"
                    className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-[#7c3aed]"
                  />
                  <button type="button" onClick={addCustomTheme} className="rounded-xl border border-slate-700 px-3 text-sm text-slate-200 hover:bg-slate-800">Adicionar</button>
                </div>
                {commonThemes.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {commonThemes.map((theme, index) => (
                      <button
                        key={`${normalizeProfileTheme(theme)}-${index}`}
                        type="button"
                        onClick={() => toggleProfileTheme(theme)}
                        aria-label={`Remover ${theme}`}
                        className="rounded-full bg-[#26352c] px-3 py-1.5 text-xs text-[#dce9df] hover:bg-rose-950/60 hover:text-rose-200"
                      >
                        {theme} <span aria-hidden="true">×</span>
                      </button>
                    ))}
                    <button type="button" onClick={() => setCommonThemes([])} className="px-2 text-xs text-slate-400 underline hover:text-white">Limpar todos</button>
                  </div>
                )}
                <p role="status" className={`text-xs ${[0, 3, 4].includes(commonThemes.length) ? 'text-slate-400' : 'text-amber-300'}`}>
                  {commonThemes.length === 0 ? 'Nenhum tema selecionado.' : `${commonThemes.length} de 4 temas selecionados.`}
                  {![0, 3, 4].includes(commonThemes.length) && ' Selecione 3 ou 4, ou limpe todos.'}
                </p>
              </fieldset>
              <fieldset className="space-y-3 rounded-2xl border border-slate-700 p-4">
                <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-300">Conquistas em destaque</legend>
                <p className="text-xs text-slate-400">Escolha até 3 conquistas desbloqueadas e ajuste a ordem.</p>
                {visibleBadges.length === 0 && <p className="text-sm text-slate-400">Nenhuma conquista desbloqueada ainda.</p>}
                {visibleBadges.map(badge => <label key={badge.id} className="flex items-center gap-2 text-sm text-slate-200">
                  <input type="checkbox" checked={featuredSelection.includes(badge.id)}
                    disabled={featuredSelection.length >= 3 && !featuredSelection.includes(badge.id)}
                    onChange={() => setFeaturedSelection(previous => previous.includes(badge.id) ? previous.filter(id => id !== badge.id) : [...previous, badge.id].slice(0, 3))} />
                  <ProfileBadge badge={badge} /> {badge.name} · {badge.tier}
                </label>)}
                <ol className="space-y-1 text-sm text-slate-200" aria-label="Ordem das conquistas">
                  {featuredSelection.map((id, index) => <li key={id} className="flex items-center justify-between gap-2">
                    <span>{index + 1}. {visibleBadges.find(badge => badge.id === id)?.name}</span>
                    <button type="button" disabled={index === 0} aria-label={`Mover ${visibleBadges.find(badge => badge.id === id)?.name} para cima`}
                      className="min-h-10 px-3 disabled:opacity-40" onClick={() => setFeaturedSelection(previous => {
                        const next = [...previous]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next;
                      })}>↑</button>
                  </li>)}
                </ol>
              </fieldset>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setEditProfileModal(false)} className="flex-1 rounded-2xl border border-slate-700 py-2 text-slate-300 hover:bg-slate-800 transition">Cancelar</button>
              <button onClick={handleSaveProfile} disabled={savingProfile || ![0, 3, 4].includes(commonThemes.length)} className="btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-50">{savingProfile ? 'Salvando...' : 'Salvar'}</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDITAR CAPA */}
      {editCoverModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-slate-900/95 border border-slate-700 p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-4">🖼️ Editar capa</h2>
            <div className="space-y-4">
              <button onClick={() => coverInputRef.current?.click()} className="w-full py-3 rounded-2xl bg-slate-800/80 border border-slate-700 text-[#60a5fa] font-medium hover:bg-slate-700 transition">📁 Upload de arquivo</button>
              <input ref={coverInputRef} type="file" accept={isProfileVerified ? 'image/*' : 'image/jpeg,image/png,image/webp'} onChange={handleCoverUpload} className="hidden" />
              <p className="text-xs text-slate-400">{animatedImageNote}</p>
              <div className="relative">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-700" /></div>
                <div className="relative flex justify-center text-xs"><span className="bg-slate-900 px-2 text-slate-500">ou</span></div>
              </div>
              <input type="text" value={coverUrlInput} onChange={(e) => setCoverUrlInput(e.target.value)} placeholder="Cole a URL da imagem" className="w-full rounded-2xl bg-slate-800/80 border border-slate-700 px-4 py-3 text-white placeholder-slate-500 outline-none focus:border-[#7c3aed]" />
              <button onClick={handleCoverUrlSave} disabled={uploading} className="btn-primary w-full disabled:opacity-50">
                {uploading ? 'Salvando...' : 'Salvar capa'}
              </button>
            </div>
            <button onClick={() => setEditCoverModal(false)} className="mt-4 w-full text-sm text-slate-500 hover:text-slate-400 transition">Cancelar</button>
          </div>
        </div>
      )}
    </BubbleHUD>
  );
}
