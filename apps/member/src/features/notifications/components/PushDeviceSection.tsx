import { BellOffIcon, BellRingIcon, SendIcon, SmartphoneIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { InfoNotice } from '@/components/common/InfoNotice';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { usePushStatus, usePushSubscribe, usePushTest, usePushUnsubscribe } from '@/data/hooks';
import { labelKeys } from '@/i18n/labels';
import { env } from '@/lib/env';

import {
  currentEndpoint,
  PushPermissionError,
  pushSupport,
  showLocalNotification,
  subscribeDevice,
  unsubscribeDevice,
} from '../push/browserPush';

/** The steps to add the app to the Home Screen of an iPhone or iPad (Web Push needs it, iOS 16.4+). */
function IosSteps() {
  const { t } = useTranslation();
  return (
    <InfoNotice tone="info" title={t('push.profile.ios.title')}>
      <p>{t('push.profile.ios.intro')}</p>
      <ol className="mt-2 list-inside list-decimal">
        <li>{t('push.profile.ios.step1')}</li>
        <li>{t('push.profile.ios.step2')}</li>
        <li>{t('push.profile.ios.step3')}</li>
        <li>{t('push.profile.ios.step4')}</li>
      </ol>
    </InfoNotice>
  );
}

/**
 * "Phone and desktop notifications" (M2j.5): this device on or off, the number of devices, and a test
 * notification. On an iPhone or iPad outside the Home Screen app it shows the steps instead. The
 * category switches for the phone sit with the email ones below.
 */
export function PushDeviceSection() {
  const { t } = useTranslation();
  const support = pushSupport();
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const status = usePushStatus(endpoint ?? null, endpoint !== undefined);
  const subscribe = usePushSubscribe();
  const unsubscribe = usePushUnsubscribe();
  const test = usePushTest();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void currentEndpoint().then(
      (value) => {
        if (live) setEndpoint(value);
      },
      () => {
        if (live) setEndpoint(null);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  const fail = (caught: unknown) => {
    if (caught instanceof PushPermissionError) {
      toast.error(t(`push.profile.${caught.reason}`));
      return;
    }
    const { key, params } = errorMessageKey(caught);
    toast.error(t(key, params));
  };

  const turnOn = async () => {
    setBusy(true);
    try {
      const subscription = await subscribeDevice();
      await subscribe.mutateAsync(subscription);
      setEndpoint(subscription.endpoint);
      toast.success(t('push.profile.turnedOn'));
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      const old = await unsubscribeDevice();
      if (old) await unsubscribe.mutateAsync(old);
      setEndpoint(null);
      toast.success(t('push.profile.turnedOff'));
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  };

  const sendTest = () =>
    test.mutate(undefined, {
      onSuccess: () => {
        toast.success(t('push.profile.testSent'));
        // Demo mode: nothing is sent, so the device shows the title itself.
        if (env.dataSource === 'mock') void showLocalNotification(t('push.titles.test'));
      },
      onError: fail,
    });

  const subscribed = status.data?.subscribed ?? false;
  // M2j decision 7: what a linked parent turned off for this minor (null otherwise)
  const parentOff = status.data?.parentOff ?? null;

  return (
    <section
      aria-labelledby="push-device-heading"
      className="flex max-w-2xl flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex items-start gap-3">
        <SmartphoneIcon aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
        <div className="flex flex-col gap-1">
          <h2 id="push-device-heading" className="text-lg">
            {t('push.profile.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('push.profile.description')}</p>
        </div>
      </div>

      {support === 'ios-home-screen' ? (
        <IosSteps />
      ) : support === 'unsupported' ? (
        <p className="text-sm text-muted-foreground">{t('push.profile.unsupported')}</p>
      ) : env.dataSource !== 'mock' && !env.vapidPublicKey ? (
        <p className="text-sm text-muted-foreground">{t('push.profile.notConfigured')}</p>
      ) : (
        <>
          <p role="status" className="font-medium">
            {subscribed ? t('push.profile.on') : t('push.profile.off')}
          </p>
          {status.data && status.data.devices > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('push.profile.devices', { count: status.data.devices })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {subscribed ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void turnOff()}
              >
                {busy ? <Spinner aria-hidden="true" /> : <BellOffIcon aria-hidden="true" />}
                {t('push.profile.turnOff')}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={busy || endpoint === undefined}
                onClick={() => void turnOn()}
              >
                {busy ? <Spinner aria-hidden="true" /> : <BellRingIcon aria-hidden="true" />}
                {t('push.profile.turnOn')}
              </Button>
            )}
            {subscribed ? (
              <Button type="button" variant="outline" disabled={test.isPending} onClick={sendTest}>
                {test.isPending ? <Spinner aria-hidden="true" /> : <SendIcon aria-hidden="true" />}
                {t('push.profile.test')}
              </Button>
            ) : null}
          </div>
        </>
      )}
      {parentOff ? (
        <InfoNotice tone="info">
          {parentOff.allOff
            ? t('push.profile.parentOffAll')
            : t('push.profile.parentOffSome', {
                categories: parentOff.categories
                  .map((category) => t(labelKeys.notificationCategory(category)))
                  .join(', '),
              })}
        </InfoNotice>
      ) : null}
      <p className="text-sm text-muted-foreground">{t('push.profile.importantNote')}</p>
    </section>
  );
}
