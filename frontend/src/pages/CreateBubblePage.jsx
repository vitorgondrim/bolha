// ============================================================
// PÁGINA: CRIAR BOLHA
// Rota: /create
//
// Formulário completo para criação de uma nova bolha.
// 
// Funcionalidades:
//   - Título (obrigatório, máx 60 caracteres)
//   - Mensagem (obrigatório, máx 500 caracteres)
//   - Upload de imagem/GIF com preview
//   - Seleção de assunto (principais + extras expansíveis)
//   - Dicas interativas (tooltip)
//   - Feedback visual: loading, erro, sucesso
//   - Redirecionamento automático após sucesso
//
// Diferente do NewBubbleForm (componente embedável),
// esta é uma página completa com layout dedicado.
// ============================================================

import { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ImagePlus, Lightbulb, X } from 'lucide-react';
import BubbleHUD from '../components/BubbleHUD';
import api from '../services/api';
import '../styles/create-bubble.css';

function CreatePageFrame({ embedded, onClose, showTips, onToggleTips, onCloseTips, children }) {
  const tipsRef = useRef(null);
  const tipsButtonRef = useRef(null);
  useEffect(() => {
    if (!showTips) return undefined;
    const closeOutside = event => {
      if (!tipsRef.current?.contains(event.target)) onCloseTips();
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [showTips, onCloseTips]);
  const page = <section className="create-bubble-page" role={embedded ? 'dialog' : undefined}
    aria-modal={embedded ? true : undefined} aria-labelledby="create-bubble-heading"
    onKeyDown={embedded ? event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'Tab') {
        const controls = [...event.currentTarget.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled])')]
          .filter(element => element.getClientRects().length);
        if (!controls.length) return;
        if (event.shiftKey && document.activeElement === controls[0]) {
          event.preventDefault();
          controls.at(-1).focus();
        } else if (!event.shiftKey && document.activeElement === controls.at(-1)) {
          event.preventDefault();
          controls[0].focus();
        }
      }
    } : undefined}>
    <header className="create-bubble-page__header">
      <div ref={tipsRef} className="create-bubble-page__help" onKeyDown={event => {
        if (event.key === 'Escape' && showTips) {
          event.preventDefault();
          event.stopPropagation();
          onCloseTips();
          tipsButtonRef.current?.focus();
        }
      }}>
        <button ref={tipsButtonRef} type="button" aria-label="Dicas" aria-expanded={showTips}
          aria-controls="create-bubble-tips" onClick={onToggleTips}>
          <Lightbulb size={18} aria-hidden="true" /><span>Dicas</span>
        </button>
        {showTips && <ul id="create-bubble-tips">
          <li>Um título claro ajuda outras pessoas a encontrar sua conversa.</li>
          <li>Escolha um assunto ou escreva um assunto personalizado.</li>
          <li>Você pode anexar uma imagem ou GIF de até 5 MB.</li>
          <li>Interações renovam a vida da bolha até o limite de 48 horas restantes.</li>
        </ul>}
      </div>
      <button type="button" className="create-bubble-page__close" onClick={onClose} aria-label="Fechar criação da conversa">
        <X size={18} aria-hidden="true" /> Fechar
      </button>
      <h1 id="create-bubble-heading">Criar Bolha</h1>
      <p>Dê vida a uma ideia. Interações renovam o contador até 48h restantes.</p>
    </header>
    {children}
  </section>;
  return embedded ? page : <BubbleHUD>{page}</BubbleHUD>;
}

function CreatePageFrame({ embedded, onClose, children }) {
  if (!embedded) return <BubbleHUD>{children}</BubbleHUD>;
  return (
    <section className="lean-action-panel" role="dialog" aria-modal="true" aria-labelledby="lean-create-heading">
      <header className="lean-action-panel__header">
        <h2 id="lean-create-heading">Criar conversa</h2>
        <button type="button" onClick={onClose} aria-label="Fechar criação da conversa">Fechar</button>
      </header>
      {children}
    </section>
  );
}

// ============================================================
// CONSTANTES
// ============================================================
const MAX_TITLE_LENGTH = 60;
const MAX_CONTENT_LENGTH = 500;
const MAX_SUBJECT_LENGTH = 24;
const hasMinimumSubjectLetters = value => (value.match(/\p{L}/gu) || []).length >= 2;
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

// Assuntos principais (sempre visíveis)
const MAIN_SUBJECTS = ['Geral', 'Desabafo', 'Ideia', 'Pergunta', 'Humor'];

// Assuntos extras (escondidos atrás de "Mostrar mais")
const EXTRA_SUBJECTS = [
  'Esportes', 'Futebol', 'Basquete', 'Filosofia', 'Arte', 'Música', 'Tecnologia', 'Ciência',
  'Inspiração', 'Crítica', 'Poesia', 'Conto', 'Review', 'Notícia', 'Tutorial',
];

function useMobileSubjects() {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 600px)').matches);
  const [ranking, setRanking] = useState(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 600px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!mobile) return undefined;
    const controller = new AbortController();
    api.get('/bubbles/commented-subjects', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setRanking(Array.isArray(data.subjects) ? data.subjects : []);
    }).catch(() => { if (!controller.signal.aborted) setRanking([]); });
    return () => controller.abort();
  }, [mobile]);
  const ranked = [...new Set((ranking || []).filter(item => typeof item === 'string' &&
    item.trim().length <= MAX_SUBJECT_LENGTH && hasMinimumSubjectLetters(item)).map(item => item.trim()))].slice(0, 5);
  const suggestions = [...ranked];
  for (const item of [...MAIN_SUBJECTS, ...EXTRA_SUBJECTS]) {
    if (suggestions.length >= 5) break;
    if (!suggestions.some(existing => existing.toLocaleLowerCase('pt-BR') === item.toLocaleLowerCase('pt-BR'))) suggestions.push(item);
  }
  return { mobile, suggestions, fallback: ranked.length < 5 };
}

function CompactSubjectPicker({ options, fallback, value, custom, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const list = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const show = () => {
    setOpen(true);
    requestAnimationFrame(() => {
      const items = [...(list.current?.querySelectorAll('[role="option"]') || [])];
      (items.find(item => item.getAttribute('aria-selected') === 'true') || items[0])?.focus();
    });
  };
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return <div ref={root} className="create-bubble-page__compact-picker" onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
    if (open && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = [...list.current.querySelectorAll('[role="option"]')];
      const index = items.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
        (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
  }}>
    <button id="create-bubble-subject" type="button" ref={trigger} aria-label="Assunto" aria-haspopup="listbox" aria-expanded={open}
      aria-controls="create-subject-options" disabled={disabled} onClick={() => open ? close() : show()}>
      {!custom && value}<ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && <div ref={list} className="create-bubble-page__options">
      <div id="create-subject-options" role="listbox" aria-label="Assuntos">
        {[...options, 'Personalizado'].map((item, index) => <button type="button" role="option" key={index}
          aria-selected={item === 'Personalizado' ? custom : !custom && item === value}
          onClick={() => { onChange(item === 'Personalizado' ? '__custom' : item); close(); }}>{item}</button>)}
      </div>
      {fallback && <small>Inclui temas básicos quando faltam temas comentados.</small>}
    </div>}
  </div>;
}

// ============================================================
// COMPONENTE PRINCIPAL
// ============================================================
export default function CreateBubblePage({ embedded = false, onClose }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { mobile, suggestions, fallback } = useMobileSubjects();

  // ============================================================
  // ESTADO DO FORMULÁRIO
  // ============================================================
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(() => searchParams.get('subject')?.slice(0, MAX_SUBJECT_LENGTH) || 'Geral');
  const [content, setContent] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [customSubject, setCustomSubject] = useState(() => Boolean(searchParams.get('subject') &&
    ![...MAIN_SUBJECTS, ...EXTRA_SUBJECTS].includes(searchParams.get('subject'))));
  const [subjectTouched, setSubjectTouched] = useState(false);
  const invalidSubject = customSubject && !hasMinimumSubjectLetters(subject);

  // ============================================================
  // REFS
  // Para focar automaticamente em campos com erro.
  // ============================================================
  const titleInputRef = useRef(null);
  const contentInputRef = useRef(null);
  const mediaInputRef = useRef(null);
  const customSubjectRef = useRef(null);
  const changeSubject = value => {
    setCustomSubject(value === '__custom');
    setSubject(value === '__custom' ? '' : value);
    setSubjectTouched(false);
    if (value === '__custom') requestAnimationFrame(() => customSubjectRef.current?.focus());
  };

  useEffect(() => () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  const closePage = () => {
    if (onClose) onClose();
    else navigate('/feed');
  };

  // ============================================================
  // HANDLER: SELEÇÃO DE ARQUIVO
  // Valida tamanho (5MB) e gera preview local.
  // ============================================================
  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    if (file.size > MAX_FILE_SIZE) {
      setError('A imagem deve ter no máximo 5MB.');
      return;
    }

    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setError('');
  };

  // ============================================================
  // HANDLER: SUBMISSÃO DO FORMULÁRIO
  // Usa FormData para enviar texto + arquivo binário.
  // ============================================================
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (invalidSubject) {
      setSubjectTouched(true);
      customSubjectRef.current?.focus();
      return;
    }

    // Validações manuais com foco no campo com erro
    if (!title.trim()) {
      setError('Dá um título legal pra sua bolha!');
      titleInputRef.current?.focus();
      return;
    }
    if (!content.trim()) {
      setError('Escreve uma mensagem antes de soprar!');
      contentInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError('');
    setSuccess(false);

    try {
      // Constrói FormData para envio multipart
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('subject', subject.trim() || 'Geral');
      formData.append('content', content.trim());

      if (imageFile) {
        formData.append('media', imageFile); // CORREÇÃO: backend espera campo 'media', não 'image'
      }

      await api.post('/bubbles', formData);

      await queryClient.invalidateQueries({ queryKey: ['bubbles'] });
      setSuccess(true);

      // Redireciona para o feed após 1.5 segundos
      setTimeout(() => {
        navigate('/feed');
      }, 1500);
    } catch (err) {
      // Extrai mensagem de erro do backend
      const errorData = err.response?.data;

      if (errorData?.message) {
        setError(errorData.message);
      } else if (errorData?.errors && errorData.errors.length > 0) {
        const firstError = errorData.errors[0];
        setError(typeof firstError === 'string' ? firstError : firstError.msg);
      } else {
        setError('Ops... não foi possível soprar sua bolha');
      }
    } finally {
      setLoading(false);
    }
  };

  // ============================================================
  // RENDER
  // ============================================================
  return (
    <CreatePageFrame embedded={embedded} onClose={closePage} showTips={showTips}
      onToggleTips={() => setShowTips(value => !value)} onCloseTips={() => setShowTips(false)}>
      <div className={`create-bubble-page__sphere${imagePreview ? ' has-media' : ''}`}>
        {imagePreview && <div className="create-bubble-page__media-layer" aria-hidden="true"><img src={imagePreview} alt="" /></div>}
        <form className="create-bubble-page__form" onSubmit={handleSubmit}>
          <div className="create-bubble-page__subject">
            <label htmlFor="create-bubble-subject" className="create-bubble-page__sr">Assunto</label>
            {customSubject && <>
              <label htmlFor="custom-bubble-subject" className="create-bubble-page__sr">Assunto personalizado</label>
              <input id="custom-bubble-subject" ref={customSubjectRef} value={subject} maxLength={MAX_SUBJECT_LENGTH}
                onChange={event => {
                  const value = event.target.value.slice(0, MAX_SUBJECT_LENGTH);
                  setSubject(value);
                  if (mobile) setSubjectTouched(Boolean(value.trim()));
                }}
                onBlur={() => { if (subject.trim()) setSubjectTouched(true); }} aria-invalid={subjectTouched && invalidSubject}
                aria-describedby={subjectTouched && invalidSubject ? 'create-subject-error' : undefined}
                placeholder="Tema personalizado" disabled={loading} />
            </>}
            {mobile ? <CompactSubjectPicker options={suggestions} fallback={fallback} value={subject}
              custom={customSubject} disabled={loading} onChange={changeSubject} /> : <><select id="create-bubble-subject"
              className={customSubject ? 'create-bubble-page__subject-picker' : undefined}
              value={customSubject ? '__custom' : subject} disabled={loading}
              onChange={event => {
                changeSubject(event.target.value);
              }}>
              {[...MAIN_SUBJECTS, ...EXTRA_SUBJECTS].map(item => <option key={item} value={item}>{item}</option>)}
              <option value="__custom">Assunto personalizado</option>
            </select>
            <ChevronDown size={15} aria-hidden="true" /></>}
            {subjectTouched && invalidSubject && <span id="create-subject-error" className="create-bubble-page__subject-error" role="alert">Use pelo menos 2 letras.</span>}
          </div>
          <div className="create-bubble-page__fields">
          {error && <p className="create-bubble-page__notice is-error" role="alert">{error}</p>}
          {success && <p className="create-bubble-page__notice" role="status">Bolha criada com sucesso!</p>}

          <div className="create-bubble-page__field create-bubble-page__title">
            <label htmlFor="create-bubble-title" className="create-bubble-page__sr">Título</label>
            <input id="create-bubble-title" ref={titleInputRef} value={title} maxLength={MAX_TITLE_LENGTH}
              onChange={event => setTitle(event.target.value.slice(0, MAX_TITLE_LENGTH))}
              placeholder="O que você quer dizer?" disabled={loading}
              aria-describedby="create-title-count" />
            <span id="create-title-count" className="create-bubble-page__count">{title.length}/{MAX_TITLE_LENGTH}</span>
          </div>
          <div className="create-bubble-page__field create-bubble-page__message">
            <label htmlFor="create-bubble-content" className="create-bubble-page__sr">Mensagem</label>
            <textarea id="create-bubble-content" ref={contentInputRef} value={content} maxLength={MAX_CONTENT_LENGTH}
              onChange={event => setContent(event.target.value.slice(0, MAX_CONTENT_LENGTH))}
              placeholder="Escreva sua ideia aqui..." rows={3} disabled={loading}
              aria-describedby="create-content-count" />
            <span id="create-content-count" className="create-bubble-page__count">{content.length}/{MAX_CONTENT_LENGTH}</span>
          </div>

          <input ref={mediaInputRef} type="file" accept="image/*" hidden disabled={loading}
            onChange={handleFileChange} aria-label="Selecionar imagem ou GIF" />
          </div>
          <div className="create-bubble-page__actions">
            <div className="create-bubble-page__tools">
              <button type="button" aria-label="Adicionar imagem ou GIF" title="Adicionar imagem ou GIF"
                onClick={() => mediaInputRef.current?.click()} disabled={loading}><ImagePlus size={18} aria-hidden="true" /></button>
              {imagePreview && <button type="button" className="create-bubble-page__remove-media"
                onClick={() => { setImageFile(null); setImagePreview(''); }}><X size={15} aria-hidden="true" /> Remover foto</button>}
            </div>
            <button type="submit" className="create-bubble-page__submit" disabled={loading || !title.trim() || !content.trim()}>
              {loading ? 'Publicando...' : 'Criar bolha'}
            </button>
          </div>
        </form>
      </div>
    </CreatePageFrame>
  );
}
