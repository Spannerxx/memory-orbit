import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewData,reviewRange} from '../src/review.js'
import {parseGoal,dayKey} from '../src/model.js'

test('回顾日历涵盖闰年、跨年和周一至周日',()=>{
  const anchor=new Date(2024,1,29,21)
  assert.equal(dayKey(reviewRange(anchor,'month',1).from),'2024-03-01')
  assert.equal(dayKey(reviewRange(anchor,'year',1).from),'2025-01-01')
  assert.equal(reviewRange(anchor,'week').label,'2024-02-26 至 2024-03-03')
})
test('那年今日、画像、同名项目按区分开，目标候选不采信助手回复',()=>{
  const now=new Date(2026,11,27)
  const row={at:+now,body:'我负责产品设计，我喜欢骑行',project:'A',scope:'a',domain:'生活'}
  const report=reviewData([row,{...row,scope:'b',body:'谢谢\n\nDSH 回复摘录\n我的目标是测试',at:+new Date(2024,11,27)}, {...row,body:'我打算去旅行'}],{range:'day',anchor:+now},now)
  assert.equal(report.profile[0][1].length,1)
  assert.equal(report.projects.length,2)
  assert.equal(report.recent.length,2)
  assert.equal(report.onThisDay.length,1)
  assert.equal(report.suggestions.length,1)
  assert.throws(()=>parseGoal({due:'2026-02-30',progress:90}))
  assert.throws(()=>parseGoal({due:'',progress:102}))
})
