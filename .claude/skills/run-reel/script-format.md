# script.json

```json
{"type":"reel","title":"Short name",
 "hooks":["five","different","hooks","best","first"],"hook_reason":"why the first one wins",
 "numbers":{"78":"https://source","3":"example"},
 "scenes":[ ... ],
 "caption":"First line works alone.\n\nMore.\n\nCall to action.","hashtags":["#max","#five"]}
```

Every scene has `kind`, optional `kicker` (small label), and `lines`: `[{"tts":"what the voice says","cap":"what the caption shows"}]`. A scene lasts as long as its lines.

| kind | Fields |
|---|---|
| title | headline, sub, size (default 88) |
| chat | name, status, messages: [{"from":"them" or "bot","text","time"}] (2-4 messages). To show a photo in the chat add `"image":"file.svg"` (or jpg, png) from the client's `brand/images/`; say "photo" only if one is shown |
| list | title, items (2-4, up to 34 characters each) |
| stat | value, label |
| versus | title, left {label,value,sub}, right {label,value,sub} (value: one short word or number) |
| cta | headline, button. Always last |

`say` (chat, list, versus): one caption word for each message, item or side, in order. Each part appears, with its sound, exactly when that word is spoken: `"say":["jawab","kaam"]`. Put the punchline part on the punchline word. Leave the last part at least 1 second on screen before its scene ends. Without `say` they are spread evenly.

Headlines: `|` new line, `[g]words[/g]` brand gradient, `[s]words[/s]` elegant italic. Up to about 14 characters a line at the default size.
Captions (`cap`): up to 60 characters. Same meaning as `tts`, in the script the audience reads.
