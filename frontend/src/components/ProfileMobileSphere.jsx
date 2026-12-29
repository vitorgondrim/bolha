import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil, Users, UserRoundCheck } from 'lucide-react';
import VerifiedBadge from './VerifiedBadge';
import ProfileBadge from './ProfileBadge';
import ProfileNotesOrb from './ProfileNotesOrb';

export default function ProfileMobileSphere({ user, displayName, themes, badges, allBadges, BubbleIcon, isMyProfile, isVisitor, onEdit, onFollow, onBlock, followUpdating, blockUpdating, isFollowing }) {
  const badgesDialog = useRef(null);
  const themesDialog = useRef(null);
  const identityRef = useRef(null);
  const bioRef = useRef(null);
  const [bioOutside, setBioOutside] = useState(false);
  useLayoutEffect(() => {
    let frame;
    const measure = () => {
      const circle = identityRef.current?.getBoundingClientRect();
      const bio = bioRef.current;
      if (!circle?.width || !bio || !identityRef.current.contains(bio)) return;
      const range = document.createRange();
      range.selectNodeContents(bio);
      const cx = circle.left + circle.width / 2, cy = circle.top + circle.height / 2;
      const fits = [...range.getClientRects()].every(rect => {
        const dy = Math.max(Math.abs(rect.top - cy), Math.abs(rect.bottom - cy));
        const half = Math.sqrt(Math.max(0, (circle.width / 2 - 3) ** 2 - dy ** 2));
        return rect.left >= cx - half && rect.right <= cx + half;
      });
      if (!fits) setBioOutside(true);
    };
    const reset = () => { setBioOutside(false); cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    reset();
    window.addEventListener('resize', reset);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', reset); };
  }, [user.bio, displayName]);
  const shortThemes = themes.filter(theme => Array.from(theme).length <= 15);
  const stats = [['Bolhas', user.bubblesCreated || 0], ['Seguindo', user.followingCount || 0], ['Seguidores', user.followerCount || 0]];
  return <section className="profile-mobile-spheres" aria-label="Perfil">
    <div className="profile-mobile-spheres__identity" ref={identityRef}>
      <div className="profile-mobile-spheres__cover" aria-hidden="true">{user.coverUrl && <img src={user.coverUrl} alt="" />}</div>
      <div className="profile-mobile-spheres__avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user.username?.charAt(0) || '?').toUpperCase()}</div>
      <h1>{displayName}</h1><p className="profile-mobile-spheres__username">@{user.username} <VerifiedBadge verificationTypes={user.verificationTypes} compact /></p>
      {user.bio && !bioOutside && <p ref={bioRef} className="profile-mobile-spheres__bio">{user.bio}</p>}
    </div>
    {user.bio && bioOutside && <p className="profile-mobile-spheres__bio profile-mobile-spheres__bio--outside">{user.bio}</p>}
    <p className="profile-mobile-spheres__since">Membro desde {new Date(user.createdAt).toLocaleDateString('pt-BR')}</p>
    <div className="profile-mobile-spheres__received" aria-label="Interações recebidas">
      {[['likes', 'Curtidas'], ['sopros', 'Sopros'], ['comments', 'Comentários']].map(([key, label]) => <span key={key}>
        {label}: {Number.isFinite(user.receivedInteractions?.[key]) ? user.receivedInteractions[key] : '—'}
      </span>)}
      <small>Desde a ativação do histórico</small>
    </div>
    <div className="profile-mobile-spheres__satellites">
      <ProfileNotesOrb username={user.username} mobile />
      <div className="profile-mobile-spheres__stats profile-mobile-spheres__glass">
        {stats.map(([label, value], index) => <div key={label}>{index === 0 ? <BubbleIcon /> : index === 1 ? <UserRoundCheck size={14} aria-hidden="true" /> : <Users size={14} aria-hidden="true" />}<span>{label}<strong>{value}</strong></span></div>)}
      </div>
      <div className="profile-mobile-spheres__themes profile-mobile-spheres__glass"><span>Temas</span>{themes.length ? shortThemes.map((theme, index) => <span key={index}>{theme}</span>) : <span>Sem temas</span>}
        {shortThemes.length !== themes.length && <><button type="button" onClick={() => themesDialog.current?.showModal()}>Ver todos</button>
          <dialog ref={themesDialog} aria-label="Temas de interesse"><h2>Temas de interesse</h2><ul>{themes.map((theme, index) => <li key={index}>{theme}</li>)}</ul><button type="button" onClick={() => themesDialog.current?.close()}>Fechar</button></dialog></>}
      </div>
      {allBadges.length > 0 && <div className="profile-mobile-spheres__badges profile-mobile-spheres__glass">
        <span>Conquistas</span><div>{badges.map(badge => <ProfileBadge key={badge.id} badge={badge} />)}</div>
        <button type="button" onClick={() => badgesDialog.current?.showModal()}>Ver todas</button>
        <dialog ref={badgesDialog} aria-label="Conquistas"><h2>Conquistas</h2><ul>{allBadges.map(badge => <li key={badge.id}><ProfileBadge badge={badge} /> {badge.name} · {badge.tier}</li>)}</ul><button type="button" onClick={() => badgesDialog.current?.close()}>Fechar</button></dialog>
      </div>}
      {(!isVisitor || isMyProfile) && <div className="profile-mobile-spheres__actions profile-mobile-spheres__glass">{isMyProfile
        ? <button type="button" onClick={onEdit}><Pencil size={18} aria-hidden="true" /> Editar perfil</button>
        : <><button type="button" onClick={onFollow} disabled={followUpdating}>{isFollowing ? 'Seguindo' : 'Seguir'}</button><button type="button" onClick={onBlock} disabled={blockUpdating}>{user.isBlocked ? 'Mostrar no feed' : 'Ocultar do feed'}</button></>}</div>}
    </div>
  </section>;
}
