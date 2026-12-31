'use client';

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { actionClass, ActionLink } from '@web/components/blocks/ActionLink';
import { Notice } from '@web/components/blocks/Notice';
import type { Dictionary } from '@web/i18n';
import { href, type Lang } from '@web/lib/routes';

import { askToken, type Failure, sendEnquiry } from './api';
import { Checkbox, fieldId, RadioGroup, SelectField, TextArea, TextField } from './fields';
import {
  emptyValues,
  ENQUIRERS,
  ENQUIRY_AGE_BANDS,
  type EnquiryValues,
  type ErrorCode,
  type Errors,
  type Field,
  FIELDS,
  isUnder14,
  MAX_LENGTH,
  toInput,
  validate,
} from './rules';
import { Turnstile } from './Turnstile';

export interface ChapterOption {
  id: string;
  slug: string;
  label: string;
}

/** The function refuses a form sent sooner than 5 seconds after its token. */
const MIN_FILL_MS = 5_250;
/** A token lives 6 hours: an older one is replaced before sending. */
const MAX_TOKEN_AGE_MS = 5.5 * 60 * 60 * 1000;

interface Token {
  token: string;
  under14: boolean;
  receivedAt: number;
}

type Problem = Exclude<Failure['kind'], 'invalid'> | 'invalid' | 'humanCheck';

const never = () => () => {};

/**
 * The enquiry form. Everything typed stays in the page's memory only: nothing goes to browser storage
 * or to the address. It is drawn in the browser only, so it can never be sent as a plain web form.
 */
export function EnquiryForm(props: FormProps) {
  const ready = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return ready ? <Form {...props} /> : null;
}

interface FormProps {
  lang: Lang;
  t: Dictionary['join'];
  url: string;
  chapters: ChapterOption[];
  chapterId?: string;
  siteKey?: string;
  memberUrl?: string;
  /** Tests shorten the wait. */
  minFillMs?: number;
}

function Form({
  lang,
  t,
  url,
  chapters,
  chapterId = '',
  siteKey,
  memberUrl,
  minFillMs = MIN_FILL_MS,
}: FormProps) {
  const [values, setValues] = useState(() => emptyValues(chapterId));
  const [errors, setErrors] = useState<Errors>({});
  /** `null` until the function has said. */
  const [under14, setUnder14] = useState<boolean | null>(null);
  /** A boy of 12 or 13 was moved to the parent's form. */
  const [moved, setMoved] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<EnquiryValues>();
  /** How many times errors were shown, so the summary takes the focus each time. */
  const [refusals, setRefusals] = useState(0);
  const [widget, setWidget] = useState(0);
  const human = useRef<string | null>(null);
  const website = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const movedNotice = useRef<HTMLDivElement>(null);
  const doneTitle = useRef<HTMLHeadingElement>(null);
  const token = useRef<Promise<Token | Failure> | null>(null);

  const getToken = useCallback(() => {
    token.current ??= askToken(url).then((answer) => {
      if (!answer.ok) {
        token.current = null;
        return answer;
      }
      setUnder14(answer.data.under14);
      return { ...answer.data, receivedAt: Date.now() };
    });
    return token.current;
  }, [url]);

  // The fill time starts when the form is shown.
  useEffect(() => {
    void getToken();
  }, [getToken]);

  // While the setting is off, a boy of 12 or 13 gets the parent's form instead.
  if (under14 === false && isUnder14(values)) {
    setValues({ ...values, enquirer: 'parent', ageBand: '' });
    setErrors({});
    setMoved(true);
  }

  useEffect(() => {
    if (moved) movedNotice.current?.focus();
  }, [moved]);
  useEffect(() => {
    if (refusals > 0) summary.current?.focus();
  }, [refusals]);
  useEffect(() => {
    if (sent) doneTitle.current?.focus();
  }, [sent]);

  const set = <K extends Field>(field: K, value: EnquiryValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (field === 'enquirer' && value !== 'parent') setMoved(false);
  };

  const showErrors = (found: Errors) => {
    setErrors(found);
    setRefusals((count) => count + 1);
  };

  const fail = (failure: Failure) => {
    if (failure.kind === 'refused') {
      // The token is spent or too old: get the next one now, so its fill time starts.
      token.current = null;
      void getToken();
    }
    if (failure.kind === 'invalid') {
      const field = FIELDS.find((name) => name === failure.field);
      if (field === 'ageBand' && values.ageBand === '12_13') {
        setUnder14(false);
        return;
      }
      if (field) {
        showErrors({ [field]: field === 'chapterId' ? 'chapterInvalid' : 'check' });
        return;
      }
    }
    setProblem(failure.kind);
  };

  const send = async () => {
    let current = await getToken();
    if ('receivedAt' in current && Date.now() - current.receivedAt > MAX_TOKEN_AGE_MS) {
      token.current = null;
      current = await getToken();
    }
    if (!('receivedAt' in current)) return fail(current);
    // The setting arrived only now: the form changes and waits to be read.
    if (!current.under14 && isUnder14(values)) return;
    const wait = current.receivedAt + minFillMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

    const answer = await sendEnquiry(url, {
      action: 'submit',
      token: current.token,
      website: website.current?.value ?? '',
      ...(human.current && { turnstileToken: human.current }),
      input: toInput(values, lang),
    });
    // The check's token works once.
    setWidget((number) => number + 1);
    if (!answer.ok) return fail(answer);
    setSent(values);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setProblem(undefined);
    const found = validate(values);
    if (Object.keys(found).length > 0) return showErrors(found);
    setErrors({});
    if (siteKey && !human.current) return setProblem('humanCheck');
    setSending(true);
    try {
      await send();
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    const chapter = chapters.find((c) => c.id === sent.chapterId);
    // Under 14 the parent is written to first, so the application is not offered to the boy himself.
    const apply = sent.enquirer === 'parent' || (sent.enquirer === 'young_man' && !isUnder14(sent));
    return (
      <div>
        <h2 ref={doneTitle} tabIndex={-1} className="text-3xl outline-none">
          {t.done.title}
        </h2>
        <p className="mt-4 text-lg">{t.done.text}</p>
        {isUnder14(sent) ? <p className="mt-3">{t.done.parentFirst}</p> : null}
        {memberUrl && apply ? (
          <>
            <p className="mt-6">{t.done.ready}</p>
            <ActionLink
              href={`${memberUrl}/apply${chapter ? `?chapter=${chapter.slug}` : ''}`}
              variant="secondary"
              className="mt-3"
            >
              {t.done.apply}
            </ActionLink>
          </>
        ) : null}
      </div>
    );
  }

  const parent = values.enquirer === 'parent';
  const textOf = (code?: ErrorCode) => (code ? t.errors[code] : undefined);
  const wrong = FIELDS.filter((field) => errors[field]);
  const input = (field: keyof typeof MAX_LENGTH | 'chapterId') => ({
    name: field,
    error: textOf(errors[field]),
    value: values[field],
    onValue: (value: string) => set(field, value),
  });

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-6">
      {wrong.length > 0 ? (
        <div ref={summary} tabIndex={-1} aria-labelledby="enquiry-summary" role="group">
          <Notice tone="error">
            <h2 id="enquiry-summary" className="text-2xl">
              {t.errors.summary}
            </h2>
            <ul className="mt-2">
              {wrong.map((field) => (
                <li key={field}>
                  <a
                    href={`#${fieldId(field)}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(fieldId(field))?.focus();
                    }}
                    className="inline-flex min-h-11 items-center underline underline-offset-4"
                  >
                    {textOf(errors[field])}
                  </a>
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      ) : null}

      <RadioGroup
        name="enquirer"
        label={t.enquirer}
        error={textOf(errors.enquirer)}
        value={values.enquirer}
        options={ENQUIRERS.map((id) => [id, t.enquirers[id]])}
        onValue={(value) => set('enquirer', value)}
      />

      {moved ? (
        <div ref={movedNotice} tabIndex={-1} role="group" aria-labelledby="enquiry-moved">
          <Notice tone="warning">
            <p id="enquiry-moved" className="font-bold">
              {t.moved.title}
            </p>
            <p>{t.moved.text}</p>
          </Notice>
        </div>
      ) : null}

      {values.enquirer === 'young_man' ? (
        <RadioGroup
          name="ageBand"
          label={t.ageBand}
          error={textOf(errors.ageBand)}
          value={values.ageBand}
          options={ENQUIRY_AGE_BANDS.map((id) => [id, t.ageBands[id]])}
          onValue={(value) => set('ageBand', value)}
        />
      ) : null}

      <SelectField {...input('chapterId')} label={t.chapter}>
        <option value="">{t.notSure}</option>
        {chapters.map((chapter) => (
          <option key={chapter.id} value={chapter.id}>
            {chapter.label}
          </option>
        ))}
      </SelectField>

      {parent ? <Notice>{t.childName}</Notice> : null}

      <TextField
        {...input('firstName')}
        label={parent ? t.parentFirstName : t.firstName}
        autoComplete="given-name"
        aria-required="true"
        maxLength={MAX_LENGTH.firstName}
      />
      <TextField
        {...input('lastName')}
        label={parent ? t.parentLastName : t.lastName}
        autoComplete="family-name"
        maxLength={MAX_LENGTH.lastName}
      />

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 font-bold">{t.contact}</legend>
        <p id="enquiry-contact-hint" className="-mt-2 text-sm text-muted-foreground">
          {t.contactHint}
        </p>
        <TextField
          {...input('email')}
          label={t.email}
          type="email"
          autoComplete="email"
          describedBy="enquiry-contact-hint"
          maxLength={MAX_LENGTH.email}
        />
        <TextField
          {...input('phone')}
          label={t.phone}
          type="tel"
          autoComplete="tel"
          describedBy="enquiry-contact-hint"
          maxLength={MAX_LENGTH.phone}
        />
      </fieldset>

      {isUnder14(values) ? (
        <fieldset className="flex flex-col gap-4 rounded-lg border border-border bg-background p-4">
          <legend className="font-bold">{t.parent}</legend>
          <p id="enquiry-parent-hint">{t.parentFirst}</p>
          <TextField
            {...input('parentEmail')}
            label={t.parentEmail}
            type="email"
            autoComplete="off"
            describedBy="enquiry-parent-hint"
            maxLength={MAX_LENGTH.parentEmail}
          />
          <TextField
            {...input('parentPhone')}
            label={t.parentPhone}
            type="tel"
            autoComplete="off"
            describedBy="enquiry-parent-hint"
            maxLength={MAX_LENGTH.parentPhone}
          />
        </fieldset>
      ) : null}

      <TextArea
        {...input('message')}
        label={t.message}
        hint={t.messageHint}
        maxLength={MAX_LENGTH.message}
      />

      {/* A field no person sees or reaches: a robot fills it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label htmlFor="enquiry-website">{t.website}</label>
        <input
          ref={website}
          id="enquiry-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <div className="border-t border-border pt-5">
        <p className="leading-relaxed">{t.privacy}</p>
        {/* A new tab, so that nothing typed is lost. */}
        <a
          href={href(lang, '/privacy')}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
        >
          {t.privacyLink}
        </a>
        <Checkbox
          name="privacyAccepted"
          label={t.accept}
          error={textOf(errors.privacyAccepted)}
          checked={values.privacyAccepted}
          onValue={(value) => set('privacyAccepted', value)}
        />
      </div>

      {siteKey ? (
        <Turnstile
          key={widget}
          siteKey={siteKey}
          language={lang}
          label={t.humanCheck}
          onToken={(value) => {
            human.current = value;
          }}
        />
      ) : null}

      {problem ? (
        <Notice tone="error" live>
          <p>{t.problems[problem]}</p>
        </Notice>
      ) : null}

      <div>
        {/* Not `disabled`: the button keeps the focus while it sends. */}
        <button
          type="submit"
          aria-disabled={sending}
          className={actionClass('primary') + ' w-full sm:w-auto'}
        >
          {sending ? t.sending : t.send}
        </button>
        <p role="status" className="sr-only">
          {sending ? t.sending : ''}
        </p>
      </div>
    </form>
  );
}
