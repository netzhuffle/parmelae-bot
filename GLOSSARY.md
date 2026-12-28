# Parmelae

Parmelae responds to Telegram messages and can schedule reminders for the chat.

## Language

**Request**
One incoming Telegram message and all the work Parmelae does in response to it. Receiving the same message again after a restart continues the same **Request**, while a new message with identical text starts a separate one.

**Requester**
The sender of the message that starts a **Request**. When Alice replies to Bob with `/comment`, Alice is the **Requester**.

**Generated reply**
A response Parmelae composes for a conversation, whether someone asks for it or Parmelae joins in spontaneously.

**Conversation endpoint**
The last message Parmelae considers when composing a **Generated reply**. When the **Requester** uses `/comment` to ask about a quoted message, the quoted message is the endpoint.

**Reminder**
A message scheduled by the **Requester** for delivery to the chat after a specified delay.

**Duplicate reminder**
A repeated instruction within one **Request** to schedule a **Reminder** with the same delay in seconds and the same text after trimming leading and trailing whitespace.

**Reminder announcement**
A separate message confirming that Parmelae scheduled a **Reminder**.

**Reminder delivery**
Sending the **Reminder** itself to the chat when it comes due.
