const { maskAnonymousBubbleAuthor } = require('../../src/utils/bubblePrivacy');

describe('maskAnonymousBubbleAuthor', () => {
  it('hides an anonymous author from other viewers', () => {
    const bubble = {
      isAnonymous: true,
      author: { _id: 'author-id', username: 'private_user' },
    };

    expect(maskAnonymousBubbleAuthor(bubble, 'other-user').author).toEqual({ username: 'Anônimo' });
    expect(bubble.author.username).toBe('private_user');
  });

  it('keeps the author id only for the author viewing their own anonymous bubble', () => {
    const bubble = {
      isAnonymous: true,
      author: { _id: 'author-id', username: 'private_user' },
    };

    expect(maskAnonymousBubbleAuthor(bubble, 'author-id').author).toEqual({
      _id: 'author-id',
      username: 'Anônimo',
    });
  });

  it('does not alter public authors', () => {
    const bubble = { isAnonymous: false, author: { username: 'public_user' } };

    expect(maskAnonymousBubbleAuthor(bubble, 'other-user')).toEqual(bubble);
  });
});
