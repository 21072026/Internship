'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { campaignLink, campaignTagFromName } from '@/lib/affiliateCampaignTag';
import { CopyLink } from './CopyLink';

// A link of its own for each channel the partner posts in, and its QR code for
// print and slides (#4214). Without a name it is the plain tracked link.
export function ChannelLink({ trackedLink }: { trackedLink: string }) {
  const L = useT().affiliatePortal;
  const toast = useToast();
  const [name, setName] = useState('');
  const link = campaignLink(trackedLink, name);

  async function downloadQr() {
    try {
      // Loaded on the click: most visits never need it.
      const { default: QRCode } = await import('qrcode');
      const a = document.createElement('a');
      a.href = await QRCode.toDataURL(link, { margin: 4, width: 1024 });
      a.download = `qr-${campaignTagFromName(name) ?? 'link'}.png`;
      a.click();
    } catch {
      toast(L.channelQrFailed, 'error');
    }
  }

  return (
    <div className="space-y-2" data-testid="affiliate-channel-link">
      <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">{L.channelTitle}</h3>
      <p className="text-sm text-gray-600 dark:text-gray-400">{L.channelHint}</p>
      <div className="max-w-sm">
        <Input
          id="affiliate-channel-name"
          label={L.channelName}
          placeholder={L.channelPlaceholder}
          value={name}
          maxLength={60}
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <CopyLink value={link} testId="affiliate-channel-link-value" />
      <Button type="button" size="sm" variant="outline" onClick={() => void downloadQr()} data-testid="affiliate-channel-qr">
        {L.channelQr}
      </Button>
    </div>
  );
}
