import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { errText, supabase } from '../lib/supabase'
import { Spinner } from '../components/ui'

export function Join() {
  const { code } = useParams<{ code: string }>()
  const nav = useNavigate()
  const [err, setErr] = useState('')
  useEffect(() => {
    supabase.rpc('join_any', { p_code: code }).then(({ data, error }) => {
      if (error) setErr(errText(error))
      else nav(data.kind === 'match' ? `/match/${data.id}` : `/game/${data.id}`, { replace: true })
    })
  }, [code, nav])
  return (
    <div className="h-dvh grid place-items-center text-center px-8">
      {err ? (
        <div>
          <div className="text-5xl mb-3">🙈</div>
          <div className="font-bold">{err}</div>
          <button onClick={() => nav('/')} className="mt-4 underline">Zur Startseite</button>
        </div>
      ) : <Spinner />}
    </div>
  )
}
