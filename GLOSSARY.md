# Parmelae

Parmelae responds to Telegram messages and can schedule reminders for the chat.

## Language

**Request**
One incoming Telegram message and all the work Parmelae does in response to it. Receiving the same message again after a restart continues the same **Request**, while a new message with identical text starts a separate one.

**Requester**
The sender of the message that starts a **Request**. When Alice replies to Bob with `/comment`, Alice is the **Requester**.

**Reminder**
A message scheduled by the **Requester** for delivery to the chat after a specified delay.

**Duplicate reminder**
A repeated instruction within one **Request** to schedule a **Reminder** with the same delay in seconds and the same text after trimming leading and trailing whitespace.

**Reminder announcement**
Confirmation that a **Reminder** has been successfully scheduled, either inline in a comment or as a separate message.

**Reminder delivery**
Sending the **Reminder** itself to the chat when it comes due.
