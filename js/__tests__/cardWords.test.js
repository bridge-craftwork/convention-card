import { describe, it, expect } from 'vitest'
import { cardWords } from '../cardWords.js'

describe('cardWords: a text value as a card prints it', () => {
  it('prints a program\'s code as words', () => {
    expect(cardWords('1nt_2nt_only').text).toBe('1NT 2NT only')
    expect(cardWords('two_lower_unbid').text).toBe('two lower unbid')
  })

  it('reads a value that only names a convention as that convention, spelled as the spec spells it', () => {
    expect(cardWords('ogust')).toEqual({ text: 'Ogust', convention: 'bidding_conventions/ogust' })
    expect(cardWords('Ogust')).toEqual({ text: 'Ogust', convention: 'bidding_conventions/ogust' })
  })

  it('keeps a person\'s words as typed', () => {
    expect(cardWords('moderate').text).toBe('moderate')
    expect(cardWords('3NT: 4♥+5♠')).toEqual({ text: '3NT: 4♥+5♠', convention: null })
    expect(cardWords('Ogust, but 3NT shows AKQ').convention).toBe(null)
  })
})
