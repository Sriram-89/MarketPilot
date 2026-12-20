import { useState } from 'react'
import { Bot, ExternalLink, Send, Sparkles, User } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge } from '../components/Badges'

interface Message {
  role: 'user' | 'assistant'
  text: string
  engine?: string
  data_mode?: string
  citations?: { title: string; source: string; url: string; mode: string }[]
}

const PROMPTS = [
  'Why was HDFCBANK flagged?',
  'What happened in the Indian market today?',
  'Which sectors show unusual activity?',
  'Are there relevant cybersecurity incidents?',
  'Compare TCS and INFY',
]

export function AssistantPage({ replayMode }: { replayMode: boolean }) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      text:
        'Hello! I am the MarketPilot AI Market Assistant. Ask me about Watchtower alerts, sector moves, company developments, cybersecurity risks, or comparisons. I use only verified platform data and never invent prices or headlines.',
      engine: 'MarketPilot Grounded Assistant',
      data_mode: replayMode ? 'HISTORICAL' : 'DELAYED',
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  const send = async (text?: string) => {
    const q = (text ?? input).trim()
    if (!q || loading) return
    setMessages((prev) => [...prev, { role: 'user', text: q }])
    setInput('')
    setLoading(true)
    try {
      const res = await api.askAssistant(q, replayMode)
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          engine: res.engine,
          data_mode: res.data_mode,
          citations: res.citations,
        },
      ])
    } catch (e: any) {
      setMessages((prev) => [...prev, { role: 'assistant', text: `Error querying assistant: ${e.message}` }])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="glass-panel rounded-2xl p-5 flex flex-col h-[calc(100vh-145px)] min-h-[540px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-navy-700/70">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-violetx-400" />
            Conversational AI Market Assistant
          </h2>
          <p className="text-xs text-slate-400">Grounded strictly in MarketPilot&apos;s active database, alerts, news, and investigations.</p>
        </div>
        <ProvenanceBadge mode={replayMode ? 'HISTORICAL' : 'DELAYED'} />
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2 py-3 border-b border-navy-800/70">
        {PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => send(p)}
            className="rounded-full border border-navy-600 bg-navy-900/80 hover:border-cyanx-500/60 px-3 py-1 text-[11px] text-slate-300 hover:text-white transition"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-auto py-4 space-y-4 pr-1">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && (
              <div className="h-8 w-8 shrink-0 rounded-xl bg-electric-600/20 border border-electric-500/40 flex items-center justify-center">
                <Bot className="h-4 w-4 text-electric-400" />
              </div>
            )}
            <div
              className={`max-w-[82%] rounded-2xl p-3.5 text-xs leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-electric-600 text-white'
                  : 'bg-navy-900/90 border border-navy-700/80 text-slate-200'
              }`}
            >
              {m.text}
              {m.citations && m.citations.length > 0 && (
                <div className="mt-3 pt-2 border-t border-navy-700/70 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Sources Cited</div>
                  {m.citations.map((c, i) => (
                    <a
                      key={i}
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-[11px] text-cyanx-400 hover:underline truncate"
                    >
                      <ExternalLink className="inline h-3 w-3 mr-1" />
                      {c.source}: {c.title}
                    </a>
                  ))}
                </div>
              )}
              {m.engine && (
                <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                  <span>{m.engine}</span>
                  {m.data_mode && <span>· {m.data_mode}</span>}
                </div>
              )}
            </div>
            {m.role === 'user' && (
              <div className="h-8 w-8 shrink-0 rounded-xl bg-navy-700 flex items-center justify-center">
                <User className="h-4 w-4 text-slate-200" />
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="text-xs text-cyanx-400 animate-pulse pl-11">Analyzing MarketPilot evidence store...</div>
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
        className="pt-3 border-t border-navy-700/70 flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about a stock, Watchtower alert, sector, macro update, or cyber risk..."
          className="flex-1 rounded-xl border border-navy-600 bg-navy-900 px-4 py-2.5 text-xs text-white focus:outline-none focus:border-electric-500"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-electric-600 hover:bg-electric-500 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white transition"
        >
          <Send className="h-3.5 w-3.5" /> Send
        </button>
      </form>
    </div>
  )
}
