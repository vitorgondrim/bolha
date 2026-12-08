import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyBubbleCategory, collectLeakedTopicGroups } from './bubbleCategories.js';

test('classifies sports bubbles in one category despite different subjects', () => {
  assert.equal(classifyBubbleCategory({ subject: 'Basquete e futebol' }).id, 'sports');
  assert.equal(classifyBubbleCategory({ subject: 'Futebol e basquete' }).id, 'sports');
});

test('normalizes Portuguese accents and classifies a known topic', () => {
  assert.equal(classifyBubbleCategory({ subject: 'Astronomia', title: 'Anéis de Saturno' }).id, 'science');
  assert.equal(classifyBubbleCategory({ subject: 'Culinária' }).id, 'food');
});

test('keeps an unfamiliar subject in its own extensible category', () => {
  const category = classifyBubbleCategory({ subject: 'Arqueologia submarina' });
  assert.equal(category.id, 'topic:arqueologia-submarina');
  assert.equal(category.label, 'Arqueologia submarina');
});

test('shows one leak notice per topic group and uses its most discussed bubble', () => {
  const leakedGroups = collectLeakedTopicGroups([
    { _id: 'mother', topicGroupId: 'group-1', subject: 'Futebol', title: 'Futebol', commentsCount: 2, hasLeaked: true },
    { _id: 'child', topicGroupId: 'group-1', parentBubble: 'mother', subject: 'Basquete', title: 'Basquete', commentsCount: 4, hasLeaked: true },
    { _id: 'other', topicGroupId: 'group-2', subject: 'Astronomia', title: 'Saturno', commentsCount: 4, hasLeaked: true },
    { _id: 'active', topicGroupId: 'group-3', subject: 'Música', hasLeaked: false },
  ]);

  assert.equal(leakedGroups.length, 2);
  assert.equal(leakedGroups.find(({ groupId }) => groupId === 'group-1').bubble._id, 'child');
  assert.equal(leakedGroups.find(({ groupId }) => groupId === 'group-2').sourceCategory.id, 'science');
});
