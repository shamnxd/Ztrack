import { Compass } from 'lucide-react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Card, EmptyState } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'

export function NotFoundPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('workspace.pages.notFoundSeoTitle'), noIndex: true })
  return (
    <Card className="mx-auto max-w-lg">
      <EmptyState
        icon={Compass}
        title={t('workspace.pages.notFoundTitle')}
        description={t('workspace.pages.notFoundDesc')}
        action={
          <Link
            to={paths.overview}
            className="text-brand-700 text-[0.8125rem] font-medium hover:underline"
          >
            {t('workspace.pages.notFoundAction')}
          </Link>
        }
      />
    </Card>
  )
}
