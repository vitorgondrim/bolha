import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import '../styles/profile-notes.css';

export default function ProfileNotesOrb({ username, mobile = false }) {
  if (!username) return null;
  return <Link to={`/recados/${encodeURIComponent(username)}`}
    className={`profile-notes-orb ${mobile ? 'profile-notes-orb--mobile' : 'profile-notes-orb--desktop'}`}
    aria-label="Recados">
    <span className="profile-notes-orb__particles" aria-hidden="true"><i /><i /><i /></span>
    <MessageCircle size={22} aria-hidden="true" /><span>Recados</span>
  </Link>;
}
