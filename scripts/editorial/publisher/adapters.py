"""Request/receipt codecs. No network client, secret discovery or automatic billing."""
import re
from urllib.parse import quote

from state import require
from writer import Temporary


def checked_post(post, path, payload, ticket):
    """Injected host handles auth and one HTTPS POST with a bounded timeout."""
    status, reply = post(path, payload, ticket)
    if status in (408, 429, 500, 502, 503, 504):
        raise Temporary(f'provider HTTP {status}')
    require(status == 200, f'generation refused, HTTP {status}')
    return reply


def responses(post):
    """OpenAI text-only Responses API. Return all billable output including reasoning."""
    def send(model, prompt, limit, ticket):
        body = dict(model=model, input=prompt.decode(), store=False, max_output_tokens=limit,
                    text={'format': {'type': 'json_object'}})
        reply = checked_post(post, '/v1/responses', body, ticket)
        usage = reply['usage']
        require(usage['total_tokens'] == usage['input_tokens'] + usage['output_tokens'],
                'inconsistent token count')
        output = [part['text'] for message in reply.get('output', [])
                  if message.get('type') == 'message' and message.get('role') == 'assistant'
                  for part in message['content'] if part['type'] == 'output_text']
        valid = reply['status'] == 'completed' and len(output) == 1
        return output[0] if valid else '', usage['input_tokens'], usage['output_tokens']
    return send


def free_gemini(post):
    """Only connect to a separately confirmed, unbilled project. No paid overflow."""
    def send(model, prompt, limit, ticket):
        require(re.fullmatch(r'gemini-[a-z0-9.-]+', model), 'invalid model id')
        body = {'contents':[{'role':'user','parts':[{'text':prompt.decode()}]}],
                'generationConfig': {'responseMimeType':'application/json',
                                     'candidateCount':1, 'maxOutputTokens':limit}}
        reply = checked_post(post, '/v1beta/models/'+quote(model)+':generateContent', body, ticket)
        usage = reply['usageMetadata']
        tokens = usage['promptTokenCount']
        choices = reply.get('candidates', [])
        raw = ''
        if len(choices) == 1 and choices[0]['finishReason'] == 'STOP':
            raw = ''.join(part.get('text','') for part in choices[0]['content']['parts']
                          if not part.get('thought'))
        return raw, tokens, usage['totalTokenCount'] - tokens
    return send
