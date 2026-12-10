import { cx } from '../lib/model'
import { MARK, WORD } from './brandPaths'

export const Mark = ({ s = 32, c }: { s?: number; c?: string }) =>
  <svg className={cx('mark', c)} width={s} height={s} viewBox="102 169 111 110" aria-hidden="true">
    {MARK.map(([d, k], i) => <path key={i} className={'lg-' + k} d={d} />)}
  </svg>

export const Word = ({ h = 30, c }: { h?: number; c?: string }) =>
  <svg className={cx('word', c)} height={h} width={h * 2.213} viewBox="326 195 135 61" role="img" aria-label="partt">
    {WORD.map(([d, k], i) => <path key={i} className={'lg-' + k} d={d} />)}
  </svg>
