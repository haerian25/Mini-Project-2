function cell(index) {
    return document.getElementById('c' + (index + 1));
}

function setCell(index, mark) {
    cell(index).textContent = mark;
}

function setLabel(id, text) {
    document.getElementById(id).textContent = text;
}

function addChatLine(text) {
    const chatLog = document.getElementById('chat-log');
    chatLog.value += text + '\n';
    chatLog.scrollTop = chatLog.scrollHeight;
}

// Pass cell index (0-8) explicitly to registered click handlers
const cellClickHandlers = [];
for (let i = 0; i < 9; i++) {
    cell(i).onclick = () => {
        for (const handler of [...cellClickHandlers]) {
            handler(i);
        }
    };
}

function onCellClick(handler) {
    cellClickHandlers.push(handler);
    return () => {
        const pos = cellClickHandlers.indexOf(handler);
        if (pos !== -1) cellClickHandlers.splice(pos, 1);
    };
}

// BroadcastChannel wrapper for tab-to-tab messaging
class Connection {
    constructor(room) {
        this.id = Math.random().toString(36).slice(2, 6);
        this.channel = new BroadcastChannel('tictactoe-' + room);
        this.handlers = [];

        this.channel.onmessage = (event) => {
            const msg = event.data;
            console.log('received', msg);
            for (const handler of [...this.handlers]) {
                handler(msg);
            }
        };
    }

    send(msg) {
        const fullMsg = { ...msg, from: this.id };
        console.log('sent', fullMsg);
        this.channel.postMessage(fullMsg);
    }

    onMessage(handler) {
        this.handlers.push(handler);
        return () => {
            this.handlers = this.handlers.filter(h => h !== handler);
        };
    }
}

let conn = null;

document.getElementById('connect-btn').onclick = () => {
    const room = document.getElementById('room-txt').value || 'room-1';
    conn = new Connection(room);
    setLabel('tab-lbl', 'Connected as tab ' + conn.id);

    document.getElementById('connect-btn').disabled = true;
    document.getElementById('room-txt').disabled = true;
    document.getElementById('host-btn').disabled = false;
    document.getElementById('join-btn').disabled = false;
    document.getElementById('chat-txt').disabled = false;
    document.getElementById('chat-btn').disabled = false;

    conn.onMessage((msg) => {
        if (msg.type === 'chat') {
            addChatLine(msg.from + ': ' + msg.text);
        }
    });
};

document.getElementById('chat-btn').onclick = () => {
    const input = document.getElementById('chat-txt');
    if (input.value === '') return;
    conn.send({ type: 'chat', text: input.value });
    addChatLine('me: ' + input.value);
    input.value = '';
};

document.getElementById('host-btn').onclick = () => {
    document.getElementById('host-btn').disabled = true;
    document.getElementById('join-btn').disabled = true;
    startAsHost();
};

document.getElementById('join-btn').onclick = () => {
    document.getElementById('host-btn').disabled = true;
    document.getElementById('join-btn').disabled = true;
    startAsGuest();
};

const TURN_TIME_MS = 60 * 1000;
let opponentId = null;

// Returns 'X', 'O', 'draw', or null if the game is still ongoing
function checkWinner(board) {
    const lines = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];

    for (const [a, b, c] of lines) {
        if (board[a] !== null && board[a] === board[b] && board[a] === board[c]) {
            return board[a];
        }
    }

    if (!board.includes(null)) {
        return 'draw';
    }

    return null;
}

// Resolves with the clicked empty cell index (0-8), or null on timeout
function waitForClick(board, timeoutMs) {
    return new Promise((resolve) => {
        let stop = () => {};

        stop = onCellClick((index) => {
            if (board[index] !== null) return;
            stop();
            resolve(index);
        });

        if (timeoutMs !== undefined) {
            setTimeout(() => {
                stop();
                resolve(null);
            }, timeoutMs);
        }
    });
}

// Resolves with the next message matching `types`, or null on timeout
function waitForMessage(types, timeoutMs) {
    return new Promise((resolve) => {
        let stop = () => {};

        stop = conn.onMessage((msg) => {
            if (!types.includes(msg.type)) return;
            stop();
            resolve(msg);
        });

        if (timeoutMs !== undefined) {
            setTimeout(() => {
                stop();
                resolve(null);
            }, timeoutMs);
        }
    });
}

async function startAsHost() {
    setLabel('game-over-lbl', 'Waiting for someone to join...');
    const helloMsg = await waitForMessage(['hello']);
    opponentId = helloMsg.from;
    setLabel('game-over-lbl', '');
    conn.send({ type: 'welcome', to: opponentId });
    await playGame('X');
}

async function startAsGuest() {
    setLabel('game-over-lbl', 'Looking for a host...');
    while (true) {
        conn.send({ type: 'hello' });
        const welcomeMsg = await waitForMessage(['welcome'], 1000);
        if (welcomeMsg !== null && welcomeMsg.to === conn.id) {
            opponentId = welcomeMsg.from;
            break;
        }
    }
    setLabel('game-over-lbl', '');
    await playGame('O');
}

async function playGame(myMark) {
    const board = [null, null, null, null, null, null, null, null, null];
    const otherMark = myMark === 'X' ? 'O' : 'X';
    let turn = 'X';
    let moveNumber = 0;

    for (let i = 0; i < 9; i++) {
        setCell(i, '');
    }
    setLabel('game-over-lbl', '');
    setLabel('me-lbl', myMark);

    while (checkWinner(board) === null) {
        setLabel('next-lbl', turn);
        const stopTimer = startCountdown(TURN_TIME_MS);

        if (turn === myMark) {
            const index = await waitForClick(board, TURN_TIME_MS);
            stopTimer();

            if (index === null) {
                conn.send({ type: 'forfeit' });
                setLabel('game-over-lbl', 'You ran out of time. You lose.');
                return;
            }

            board[index] = myMark;
            setCell(index, myMark);
            conn.send({ type: 'move', index, n: moveNumber });
        } else {
            const msg = await waitForMessage(['move', 'forfeit'], TURN_TIME_MS + 1000);
            stopTimer();

            if (msg === null || msg.type === 'forfeit') {
                setLabel('game-over-lbl', 'No move from your opponent in time. You win!');
                return;
            }

            board[msg.index] = otherMark;
            setCell(msg.index, otherMark);
        }

        moveNumber += 1;
        turn = turn === 'X' ? 'O' : 'X';
    }

    const winner = checkWinner(board);
    if (winner === 'draw') {
        setLabel('game-over-lbl', "It's a draw!");
    } else if (winner === myMark) {
        setLabel('game-over-lbl', 'You win!');
    } else {
        setLabel('game-over-lbl', 'You lose.');
    }
}

function startCountdown(ms) {
    const endTime = Date.now() + ms;
    const show = () => {
        const secondsLeft = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
        setLabel('timer-lbl', secondsLeft);
    };
    show();
    const interval = setInterval(show, 250);
    return () => {
        clearInterval(interval);
        setLabel('timer-lbl', '');
    };
}