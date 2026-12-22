import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[96px] w-full resize-y rounded-xl border border-[color:var(--line)] bg-[color:var(--ink-2)] px-4 py-2.5 font-serif text-[16px] leading-normal text-[color:var(--text)] transition-colors placeholder:text-[color:var(--text-mute)] focus-visible:border-[color:var(--gold)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
