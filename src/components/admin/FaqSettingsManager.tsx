"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Edit3,
  Eye,
  HelpCircle,
  MoveDown,
  MoveUp,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  FAQ_CATEGORIES,
  FAQ_CATEGORY_LABELS,
  FaqCategory,
  FaqItem,
  FaqTemplateParams,
  getDefaultFaqs,
} from "@/lib/default-faqs";

interface FaqSettingsManagerProps {
  faqs: FaqItem[];
  defaultParams: FaqTemplateParams;
  onChange: (nextFaqs: FaqItem[]) => void;
  onFeedback: (fb: { type: "success" | "error"; msg: string } | null) => void;
}

const CATEGORY_BADGE_STYLES: Record<FaqCategory, string> = {
  SESSIONS: "bg-sky-50 text-[#245bcb] border-sky-200/80",
  PRICING: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  BOOKING: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  SAFETY: "bg-amber-50 text-amber-800 border-amber-200/80",
};

export default function FaqSettingsManager({
  faqs,
  defaultParams,
  onChange,
  onFeedback,
}: FaqSettingsManagerProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [form, setForm] = useState<FaqItem>({
    id: "",
    category: "SESSIONS",
    question: "",
    answer: "",
  });

  const filteredFaqs = useMemo(() => {
    return categoryFilter === "ALL"
      ? faqs
      : faqs.filter((item) => item.category === categoryFilter);
  }, [faqs, categoryFilter]);

  const handleOpenAdd = () => {
    setEditingIndex(null);
    setModalError(null);
    setForm({
      id: `faq-${Date.now()}`,
      category:
        categoryFilter !== "ALL" ? (categoryFilter as FaqCategory) : "SESSIONS",
      question: "",
      answer: "",
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (faqId: string) => {
    const idx = faqs.findIndex((f) => f.id === faqId);
    if (idx === -1) return;
    setEditingIndex(idx);
    setModalError(null);
    setForm({ ...faqs[idx] });
    setIsModalOpen(true);
  };

  const handleSaveModal = () => {
    const cleanQuestion = form.question.trim();
    const cleanAnswer = form.answer.trim();
    if (cleanQuestion.length < 3 || cleanQuestion.length > 200) {
      setModalError("Question must be between 3 and 200 characters.");
      return;
    }
    if (cleanAnswer.length < 5 || cleanAnswer.length > 1000) {
      setModalError("Answer must be between 5 and 1000 characters.");
      return;
    }

    let updated: FaqItem[];
    if (editingIndex !== null && editingIndex >= 0) {
      updated = [...faqs];
      updated[editingIndex] = {
        ...form,
        question: cleanQuestion,
        answer: cleanAnswer,
      };
    } else {
      updated = [
        ...faqs,
        {
          id: form.id || `faq-${Date.now()}`,
          category: form.category,
          question: cleanQuestion,
          answer: cleanAnswer,
        },
      ];
    }

    onChange(updated);
    setIsModalOpen(false);
    setModalError(null);
    onFeedback({
      type: "success",
      msg:
        editingIndex !== null
          ? "FAQ updated in draft. Click 'Save Changes' below to publish."
          : "FAQ added to draft. Click 'Save Changes' below to publish.",
    });
  };

  const handleDelete = (faqId: string) => {
    if (faqs.length <= 1) {
      setConfirmDeleteId(null);
      onFeedback({
        type: "error",
        msg: "At least 1 FAQ item must remain. Edit it or reset to defaults instead.",
      });
      return;
    }
    const item = faqs.find((f) => f.id === faqId);
    if (!item) return;
    onChange(faqs.filter((f) => f.id !== faqId));
    setConfirmDeleteId(null);
    onFeedback({
      type: "success",
      msg: `Removed '${item.question}' from draft. Click 'Save Changes' to publish.`,
    });
  };

  const handleMove = (faqId: string, direction: "up" | "down") => {
    const idx = faqs.findIndex((f) => f.id === faqId);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= faqs.length) return;
    const updated = [...faqs];
    const [moved] = updated.splice(idx, 1);
    updated.splice(targetIdx, 0, moved);
    onChange(updated);
  };

  const handleResetDefaults = () => {
    onChange(getDefaultFaqs(defaultParams));
    setConfirmReset(false);
    onFeedback({
      type: "success",
      msg: "FAQs reset to live pool defaults. Click 'Save Changes' to publish.",
    });
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-bold text-base text-slate-900">
            Public FAQs ({faqs.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage questions and answers shown on the public homepage FAQ section.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/#faq"
            target="_blank"
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" />
            View site
          </Link>

          {confirmReset ? (
            <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1 text-xs">
              <span className="font-medium text-rose-700">Reset to defaults?</span>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="px-2 py-0.5 bg-rose-600 text-white rounded-lg font-medium"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-0.5 text-slate-600 font-medium"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-1.5 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset defaults
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-3.5 py-1.5 bg-[#245bcb] hover:bg-[#184ba9] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Add FAQ
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
        {FAQ_CATEGORIES.map((cat) => {
          const count =
            cat.id === "ALL"
              ? faqs.length
              : faqs.filter((f) => f.category === cat.id).length;
          const isSelected = categoryFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-3 py-1.5 rounded-xl font-medium whitespace-nowrap text-xs flex items-center gap-1.5 transition ${
                isSelected
                  ? "bg-[#245bcb] text-white"
                  : "bg-slate-100 hover:bg-slate-200 text-slate-600"
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`text-xs px-1.5 rounded-md tabular-nums ${
                  isSelected ? "bg-white/20 text-white" : "bg-white text-slate-500"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* FAQ Items List */}
      {filteredFaqs.length === 0 ? (
        <div className="p-10 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl space-y-2.5">
          <HelpCircle className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="font-medium text-xs text-slate-700">
            No FAQ items in this category
          </p>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-3.5 py-1.5 bg-[#245bcb] text-white text-xs font-semibold rounded-xl"
          >
            Add FAQ
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFaqs.map((item) => {
            const globalIdx = faqs.findIndex((f) => f.id === item.id);
            const isConfirmingDelete = confirmDeleteId === item.id;
            return (
              <div key={item.id} className="admin-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={`px-2.5 py-0.5 rounded-lg border text-xs font-semibold ${
                      CATEGORY_BADGE_STYLES[item.category] ||
                      CATEGORY_BADGE_STYLES.SESSIONS
                    }`}
                  >
                    {FAQ_CATEGORY_LABELS[item.category] || item.category}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold tabular-nums">
                    #{globalIdx + 1}
                  </span>
                </div>

                <div className="space-y-1">
                  <h3 className="font-semibold text-sm text-slate-900">
                    {item.question}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                    {item.answer}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 text-xs">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleMove(item.id, "up")}
                      disabled={globalIdx === 0}
                      title="Move up"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <MoveUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(item.id, "down")}
                      disabled={globalIdx === faqs.length - 1}
                      title="Move down"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                    >
                      <MoveDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        className="px-2.5 py-1 bg-rose-600 text-white rounded-lg font-medium"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-slate-500 font-medium"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item.id)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-lg text-xs inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                        title="Delete FAQ"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit FAQ Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div
            className="bg-white w-full max-w-xl rounded-2xl p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {editingIndex !== null ? "Edit FAQ Item" : "Add FAQ Item"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Shown in the public homepage FAQ section.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {modalError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Category
                </label>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as FaqCategory })
                  }
                  className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl font-medium text-slate-900"
                >
                  <option value="SESSIONS">Sessions &amp; Timing (SESSIONS)</option>
                  <option value="PRICING">Pricing &amp; Advance (PRICING)</option>
                  <option value="BOOKING">Booking &amp; Rescheduling (BOOKING)</option>
                  <option value="SAFETY">Safety &amp; Hygiene (SAFETY)</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">
                    Question <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {form.question.trim().length}/200
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={200}
                  value={form.question}
                  onChange={(e) => setForm({ ...form, question: e.target.value })}
                  placeholder="e.g. Is parking available at the facility?"
                  className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl font-medium text-slate-900"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">
                    Answer <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {form.answer.trim().length}/1000
                  </span>
                </div>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={form.answer}
                  onChange={(e) => setForm({ ...form, answer: e.target.value })}
                  placeholder="Write a clear, helpful answer for guests..."
                  className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl text-slate-900 leading-relaxed"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveModal}
                className="px-4 py-2 bg-[#245bcb] hover:bg-[#184ba9] text-white font-semibold rounded-xl text-xs"
              >
                {editingIndex !== null ? "Apply changes" : "Add to draft"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
