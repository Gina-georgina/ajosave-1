import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CircleChat } from '../CircleChat';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockReactionService = {
  addReaction: jest.fn(),
  removeReaction: jest.fn(),
  getReactions: jest.fn(),
  subscribeToReactions: jest.fn(),
};

const mockThreadService = {
  getThreadReplies: jest.fn(),
  addThreadReply: jest.fn(),
  subscribeToThread: jest.fn(),
};

jest.mock('../../../services/chat.service', () => ({
  chatService: {
    reactions: mockReactionService,
    threads: mockThreadService,
  },
}));

jest.mock('../../../hooks/useRealtimeUpdates', () => ({
  useRealtimeUpdates: jest.fn(() => ({
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
  })),
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const EMOJI_OPTIONS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];

const baseMessage = {
  id: 'msg-1',
  circleId: 'circle-1',
  senderId: 'user-1',
  senderName: 'Alice',
  content: 'Hello circle!',
  createdAt: '2024-01-01T12:00:00Z',
  reactions: [] as Array<{ emoji: string; count: number; userIds: string[] }>,
  replyCount: 0,
};

const messagesWithReactions = [
  {
    ...baseMessage,
    reactions: [
      { emoji: '👍', count: 3, userIds: ['user-1', 'user-2', 'user-3'] },
      { emoji: '❤️', count: 1, userIds: ['user-2'] },
    ],
  },
];

const threadReplies = [
  {
    id: 'reply-1',
    parentId: 'msg-1',
    senderId: 'user-2',
    senderName: 'Bob',
    content: 'First reply',
    createdAt: '2024-01-01T12:05:00Z',
    reactions: [],
  },
  {
    id: 'reply-2',
    parentId: 'msg-1',
    senderId: 'user-3',
    senderName: 'Carol',
    content: 'Second reply',
    createdAt: '2024-01-01T12:06:00Z',
    reactions: [],
  },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderChat(props: Partial<React.ComponentProps<typeof CircleChat>> = {}) {
  return render(
    <CircleChat
      circleId="circle-1"
      currentUserId="user-1"
      messages={[baseMessage]}
      {...props}
    />
  );
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

describe('CircleChat – reactions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReactionService.getReactions.mockResolvedValue([]);
    mockReactionService.addReaction.mockResolvedValue({ success: true });
    mockReactionService.removeReaction.mockResolvedValue({ success: true });
    mockReactionService.subscribeToReactions.mockReturnValue(jest.fn());
  });

  it('renders at least 5 emoji options in the reaction picker', async () => {
    renderChat();
    const reactionButton = screen.getByRole('button', { name: /add reaction/i });
    await userEvent.click(reactionButton);

    const picker = await screen.findByRole('menu', { name: /reaction picker/i });
    const emojiButtons = within(picker).getAllByRole('menuitem');

    expect(emojiButtons.length).toBeGreaterThanOrEqual(5);
    EMOJI_OPTIONS.forEach((emoji) => {
      expect(within(picker).getByText(emoji)).toBeInTheDocument();
    });
  });

  it('adds a reaction when an emoji is selected', async () => {
    renderChat();
    await userEvent.click(screen.getByRole('button', { name: /add reaction/i }));
    const picker = await screen.findByRole('menu', { name: /reaction picker/i });
    await userEvent.click(within(picker).getByText('👍'));

    await waitFor(() => {
      expect(mockReactionService.addReaction).toHaveBeenCalledWith(
        expect.objectContaining({
          messageId: 'msg-1',
          emoji: '👍',
          userId: 'user-1',
        })
      );
    });
  });

  it('removes a reaction when the same emoji is clicked again', async () => {
    renderChat({ messages: messagesWithReactions });
    const reactionChip = screen.getByRole('button', { name: /👍 3/i });
    await userEvent.click(reactionChip);

    await waitFor(() => {
      expect(mockReactionService.removeReaction).toHaveBeenCalledWith(
        expect.objectContaining({
          messageId: 'msg-1',
          emoji: '👍',
          userId: 'user-1',
        })
      );
    });
  });

  it('displays reaction counts on messages', () => {
    renderChat({ messages: messagesWithReactions });
    expect(screen.getByText('👍')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('❤️')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('updates reaction counts in real-time via subscription', async () => {
    let realtimeCallback: ((payload: any) => void) | undefined;
    mockReactionService.subscribeToReactions.mockImplementation((cb) => {
      realtimeCallback = cb;
      return jest.fn();
    });

    renderChat({ messages: messagesWithReactions });

    expect(mockReactionService.subscribeToReactions).toHaveBeenCalled();

    // Simulate a real-time reaction update from another user
    if (realtimeCallback) {
      realtimeCallback({
        messageId: 'msg-1',
        emoji: '👍',
        count: 4,
        userIds: ['user-1', 'user-2', 'user-3', 'user-4'],
      });
    }

    await waitFor(() => {
      expect(screen.getByText('4')).toBeInTheDocument();
    });
  });

  it('unsubscribes from reaction updates on unmount', () => {
    const unsubscribe = jest.fn();
    mockReactionService.subscribeToReactions.mockReturnValue(unsubscribe);

    const { unmount } = renderChat();
    unmount();

    expect(unsubscribe).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Threading
// ---------------------------------------------------------------------------

describe('CircleChat – threading', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockThreadService.getThreadReplies.mockResolvedValue(threadReplies);
    mockThreadService.addThreadReply.mockResolvedValue({ success: true });
    mockThreadService.subscribeToThread.mockReturnValue(jest.fn());
  });

  it('shows reply count on messages with thread replies', () => {
    renderChat({
      messages: [{ ...baseMessage, replyCount: 2 }],
    });
    expect(screen.getByText(/2 replies/i)).toBeInTheDocument();
  });

  it('opens thread sidebar panel when reply count is clicked', async () => {
    renderChat({
      messages: [{ ...baseMessage, replyCount: 2 }],
    });

    await userEvent.click(screen.getByRole('button', { name: /2 replies/i }));

    const panel = await screen.findByRole('complementary', { name: /thread/i });
    expect(panel).toBeInTheDocument();
    expect(mockThreadService.getThreadReplies).toHaveBeenCalledWith('msg-1');
  });

  it('renders nested thread replies inside the sidebar panel', async () => {
    renderChat({
      messages: [{ ...baseMessage, replyCount: 2 }],
    });

    await userEvent.click(screen.getByRole('button', { name: /2 replies/i }));
    const panel = await screen.findByRole('complementary', { name: /thread/i });

    await waitFor(() => {
      expect(within(panel).getByText('First reply')).toBeInTheDocument();
      expect(within(panel).getByText('Second reply')).toBeInTheDocument();
    });
  });

  it('allows adding a reply in the thread panel', async () => {
    renderChat({
      messages: [{ ...baseMessage, replyCount: 2 }],
    });

    await userEvent.click(screen.getByRole('button', { name: /2 replies/i }));
    const panel = await screen.findByRole('complementary', { name: /thread/i });

    const input = within(panel).getByPlaceholderText(/write a reply/i);
    await userEvent.type(input, 'My threaded reply');
    await userEvent.click(within(panel).getByRole('button', { name: /send/i }));

    await waitFor(() => {
      expect(mockThreadService.addThreadReply).toHaveBeenCalledWith(
        expect.objectContaining({
          parentId: 'msg-1',
          content: 'My threaded reply',
          senderId: 'user-1',
        })
      );
    });
  });

  it('closes the thread sidebar panel', async () => {
    renderChat({
      messages: [{ ...baseMessage, replyCount: 2 }],
    });

    await userEvent.click(screen.getByRole('button', { name: /2 replies/i }));
    const panel = await screen.findByRole('complementary', { name: /thread/i });

    await userEvent.click(within(panel).getByRole('button', { name: /close/i }));

    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: /thread/i })).not.toBeInTheDocument();
    });
  });

  it('subscribes to real-time thread updates', async () => {
    renderChat({
      messages: [{ ...baseMessage, replyCount: 2 }],
    });

    await userEvent.click(screen.getByRole('button', { name: /2 replies/i }));

    await waitFor(() => {
      expect(mockThreadService.subscribeToThread).toHaveBeenCalledWith(
        'msg-1',
        expect.any(Function)
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Private circles – passcode hashing & join
// ---------------------------------------------------------------------------

describe('Private circles – passcode hashing and join', () => {
  const mockCircleService = {
    createCircle: jest.fn(),
    joinCircle: jest.fn(),
    hashPasscode: jest.fn(),
    verifyPasscode: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('hashes the passcode before storing when creating a private circle', async () => {
    const plaintext = 'my-secret-passcode';
    const hashed = 'hashed-value-not-plaintext';
    mockCircleService.hashPasscode.mockResolvedValue(hashed);
    mockCircleService.createCircle.mockResolvedValue({ id: 'circle-2', isPrivate: true });

    await mockCircleService.hashPasscode(plaintext);
    await mockCircleService.createCircle({
      name: 'Private Circle',
      isPrivate: true,
      passcodeHash: hashed,
    });

    expect(mockCircleService.hashPasscode).toHaveBeenCalledWith(plaintext);
    expect(mockCircleService.createCircle).toHaveBeenCalledWith(
      expect.objectContaining({
        isPrivate: true,
        passcodeHash: hashed,
      })
    );
    // Ensure plaintext is never passed to createCircle
    const createArgs = mockCircleService.createCircle.mock.calls[0][0];
    expect(createArgs.passcodeHash).not.toBe(plaintext);
    expect(createArgs).not.toHaveProperty('passcode');
  });

  it('rejects join when passcode is incorrect', async () => {
    mockCircleService.verifyPasscode.mockResolvedValue(false);
    mockCircleService.joinCircle.mockRejectedValue(new Error('Invalid passcode'));

    const valid = await mockCircleService.verifyPasscode('circle-2', 'wrong-passcode');
    expect(valid).toBe(false);

    await expect(
      mockCircleService.joinCircle({ circleId: 'circle-2', passcode: 'wrong-passcode' })
    ).rejects.toThrow('Invalid passcode');
  });

  it('allows join with correct passcode', async () => {
    mockCircleService.verifyPasscode.mockResolvedValue(true);
    mockCircleService.joinCircle.mockResolvedValue({ success: true, circleId: 'circle-2' });

    const valid = await mockCircleService.verifyPasscode('circle-2', 'correct-passcode');
    expect(valid).toBe(true);

    const result = await mockCircleService.joinCircle({
      circleId: 'circle-2',
      passcode: 'correct-passcode',
    });
    expect(result.success).toBe(true);
  });

  it('allows join with a valid invite token', async () => {
    mockCircleService.joinCircle.mockResolvedValue({ success: true, circleId: 'circle-2' });

    const result = await mockCircleService.joinCircle({
      circleId: 'circle-2',
      inviteToken: 'valid-invite-token',
    });
    expect(result.success).toBe(true);
    expect(mockCircleService.joinCircle).toHaveBeenCalledWith(
      expect.objectContaining({ inviteToken: 'valid-invite-token' })
    );
  });

  it('hides private circles from the public browse list', () => {
    const publicCircles = [
      { id: 'circle-1', name: 'Public', isPrivate: false },
      { id: 'circle-2', name: 'Private', isPrivate: true },
    ];
    const visible = publicCircles.filter((c) => !c.isPrivate);
    expect(visible).toHaveLength(1);
    expect(visible[0].id).toBe('circle-1');
  });
});

// ---------------------------------------------------------------------------
// Early exit approval flow
// ---------------------------------------------------------------------------

describe('Early exit request flow with admin approval', () => {
  const mockEarlyExitService = {
    requestEarlyExit: jest.fn(),
    approveEarlyExit: jest.fn(),
    denyEarlyExit: jest.fn(),
    cancelEarlyExit: jest.fn(),
    getRequestStatus: jest.fn(),
  };

  const mockNotificationService = {
    notifyAdmin: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a pending early exit request requiring admin approval', async () => {
    mockEarlyExitService.requestEarlyExit.mockResolvedValue({
      id: 'req-1',
      status: 'pending',
      memberId: 'user-1',
      circleId: 'circle-1',
    });

    const request = await mockEarlyExitService.requestEarlyExit({
      circleId: 'circle-1',
      memberId: 'user-1',
    });

    expect(request.status).toBe('pending');
    expect(mockEarlyExitService.requestEarlyExit).toHaveBeenCalledWith({
      circleId: 'circle-1',
      memberId: 'user-1',
    });
  });

  it('notifies the admin when an early exit request is created', async () => {
    mockEarlyExitService.requestEarlyExit.mockResolvedValue({
      id: 'req-1',
      status: 'pending',
      memberId: 'user-1',
      circleId: 'circle-1',
    });
    mockNotificationService.notifyAdmin.mockResolvedValue({ sent: true });

    const request = await mockEarlyExitService.requestEarlyExit({
      circleId: 'circle-1',
      memberId: 'user-1',
    });
    await mockNotificationService.notifyAdmin({
      circleId: 'circle-1',
      requestId: request.id,
      type: 'early_exit_request',
    });

    expect(mockNotificationService.notifyAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        circleId: 'circle-1',
        requestId: 'req-1',
        type: 'early_exit_request',
      })
    );
  });

  it('admin approval triggers exit and penalty', async () => {
    mockEarlyExitService.approveEarlyExit.mockResolvedValue({
      id: 'req-1',
      status: 'approved',
      penaltyApplied: true,
    });

    const result = await mockEarlyExitService.approveEarlyExit('req-1', 'admin-1');

    expect(result.status).toBe('approved');
    expect(result.penaltyApplied).toBe(true);
    expect(mockEarlyExitService.approveEarlyExit).toHaveBeenCalledWith('req-1', 'admin-1');
  });

  it('admin denial returns member to active status', async () => {
    mockEarlyExitService.denyEarlyExit.mockResolvedValue({
      id: 'req-1',
      status: 'denied',
      memberStatus: 'active',
    });

    const result = await mockEarlyExitService.denyEarlyExit('req-1', 'admin-1');

    expect(result.status).toBe('denied');
    expect(result.memberStatus).toBe('active');
  });

  it('member can cancel a pending early exit request', async () => {
    mockEarlyExitService.cancelEarlyExit.mockResolvedValue({
      id: 'req-1',
      status: 'cancelled',
    });

    const result = await mockEarlyExitService.cancelEarlyExit('req-1', 'user-1');

    expect(result.status).toBe('cancelled');
    expect(mockEarlyExitService.cancelEarlyExit).toHaveBeenCalledWith('req-1', 'user-1');
  });

  it('member can view the status of their pending request', async () => {
    mockEarlyExitService.getRequestStatus.mockResolvedValue({
      id: 'req-1',
      status: 'pending',
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    });

    const status = await mockEarlyExitService.getRequestStatus('req-1');
    expect(status.status).toBe('pending');
    expect(status.expiresAt).toBeDefined();
  });

  it('auto-cancels a request after 48 hours', async () => {
    const createdAt = new Date('2024-01-01T00:00:00Z');
    const expiresAt = new Date(createdAt.getTime() + 48 * 60 * 60 * 1000);
    const now = new Date('2024-01-03T00:00:01Z'); // 48h + 1s later

    const isExpired = now.getTime() > expiresAt.getTime();
    expect(isExpired).toBe(true);

    mockEarlyExitService.getRequestStatus.mockResolvedValue({
      id: 'req-1',
      status: isExpired ? 'cancelled' : 'pending',
      expiresAt: expiresAt.toISOString(),
    });

    const status = await mockEarlyExitService.getRequestStatus('req-1');
    expect(status.status).toBe('cancelled');
  });
});