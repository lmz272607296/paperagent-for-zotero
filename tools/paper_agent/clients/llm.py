from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional

import requests


class LLMError(RuntimeError):
    def __init__(self, message: str, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


def extract_json(text: str) -> Dict[str, Any]:
    if not text:
        raise LLMError("模型返回为空, 无法解析 JSON")
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise LLMError("模型未返回 JSON 对象: " + text[:200])
    try:
        return json.loads(text[start:end + 1])
    except json.JSONDecodeError as exc:
        raise LLMError("JSON 解析失败: %s | 原文: %s" % (exc, text[:200]))


class LLMClient:
    def __init__(self, base_url: str, api_key: str, model: str, timeout: int = 180):
        if not base_url or not model:
            raise LLMError("未配置 LLM: 请在 .env 填写 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL")
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.timeout = timeout

    def chat(
        self,
        system: str,
        user: str,
        temperature: float = 0.2,
        max_tokens: int = 4000,
        response_format: Optional[Dict[str, str]] = None,
    ) -> str:
        url = self.base_url + "/chat/completions"
        payload: Dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if response_format:
            payload["response_format"] = response_format
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = "Bearer " + self.api_key
        try:
            resp = requests.post(url, json=payload, headers=headers, timeout=self.timeout)
        except requests.RequestException as exc:
            raise LLMError("LLM 网络请求失败: %s" % exc) from exc
        if resp.status_code >= 400:
            raise LLMError(
                "LLM 接口返回 %s: %s" % (resp.status_code, resp.text[:300]),
                status=resp.status_code,
            )
        try:
            data = resp.json()
            return data["choices"][0]["message"]["content"] or ""
        except (KeyError, ValueError, IndexError) as exc:
            raise LLMError("LLM 响应格式异常: %s" % resp.text[:300]) from exc

    def chat_json(
        self,
        system: str,
        user: str,
        temperature: float = 0.1,
        max_tokens: int = 4000,
    ) -> Dict[str, Any]:
        strict_system = system + "\n重要: 只输出一个合法 JSON 对象, 不要输出任何其他文字。"
        try:
            text = self.chat(
                strict_system,
                user,
                temperature=temperature,
                max_tokens=max_tokens,
                response_format={"type": "json_object"},
            )
        except LLMError as exc:
            if exc.status == 400:
                text = self.chat(strict_system, user, temperature=temperature, max_tokens=max_tokens)
            else:
                raise
        try:
            return extract_json(text)
        except LLMError:
            retry_budget = max(int(max_tokens * 2), 8000)
            text = self.chat(strict_system, user, temperature=temperature, max_tokens=retry_budget)
            return extract_json(text)

    def ping(self) -> str:
        reply = self.chat("你是连通性测试助手。", "请直接回复: 正常", temperature=0, max_tokens=64)
        return reply.strip() or "(推理模型: 无显式文本, 连接正常)"
